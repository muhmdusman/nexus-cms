/**
 * Contract suites. Every adapter of a port must pass the suite for that port.
 * Usage (in an adapter's test file):
 *   storageContract("s3-seaweedfs", async () => ({ storage, cleanup }));
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JobWorker, PermanentJobError } from "../job-worker.ts";
import type { AuthProvider } from "../ports/auth.ts";
import type { Cache } from "../ports/cache.ts";
import type { JobQueue } from "../ports/queue.ts";
import type { MalwareScanner } from "../ports/scanner.ts";
import type { ObjectStorage } from "../ports/storage.ts";
import type { RateLimiter } from "../ports/rate-limit.ts";
import { LocalAuthProvider, type AuthStore } from "../adapters/local-auth.ts";
import { MemoryEmailSender } from "../adapters/email.ts";

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array): string => new TextDecoder().decode(b);

// ---------------------------------------------------------------- ObjectStorage
export function storageContract(name: string, factory: () => Promise<{ storage: ObjectStorage; cleanup(): Promise<void> }>): void {
  describe(`ObjectStorage contract: ${name}`, () => {
    const withStorage = async (fn: (s: ObjectStorage) => Promise<void>): Promise<void> => {
      const { storage, cleanup } = await factory();
      try {
        await fn(storage);
      } finally {
        await cleanup();
      }
    };

    it("round-trips bytes and content type", () =>
      withStorage(async (s) => {
        await s.put("quarantine/org/up1/a.txt", bytes("hello"), { contentType: "text/plain" });
        const got = await s.get("quarantine/org/up1/a.txt");
        assert.ok(got);
        assert.equal(text(got.body), "hello");
        assert.equal(got.size, 5);
        assert.equal(got.contentType, "text/plain");
      }));

    it("returns null for missing objects", () =>
      withStorage(async (s) => {
        assert.equal(await s.get("nope/x"), null);
        assert.equal(await s.head("nope/x"), null);
      }));

    it("overwrites existing keys", () =>
      withStorage(async (s) => {
        await s.put("k/a", bytes("one"));
        await s.put("k/a", bytes("three"));
        assert.equal(text((await s.get("k/a"))!.body), "three");
      }));

    it("deletes, and deleting a missing key succeeds", () =>
      withStorage(async (s) => {
        await s.put("k/a", bytes("x"));
        await s.delete("k/a");
        await s.delete("k/a");
        assert.equal(await s.head("k/a"), null);
      }));

    it("copies objects and keeps the source", () =>
      withStorage(async (s) => {
        await s.put("quarantine/o/u/f.bin", bytes("data"), { contentType: "image/png" });
        await s.copy("quarantine/o/u/f.bin", "processed/o/s/m/original/f.bin");
        const copy = await s.get("processed/o/s/m/original/f.bin");
        assert.equal(text(copy!.body), "data");
        assert.equal(copy!.contentType, "image/png");
        assert.ok(await s.head("quarantine/o/u/f.bin"));
      }));

    it("copy of a missing source rejects", () =>
      withStorage(async (s) => {
        await assert.rejects(s.copy("missing/a", "dst/a"));
      }));

    it("lists by prefix in key order", () =>
      withStorage(async (s) => {
        await s.put("p/b", bytes("1"));
        await s.put("p/a", bytes("1"));
        await s.put("p/sub/c", bytes("1"));
        await s.put("q/z", bytes("1"));
        assert.deepEqual(
          (await s.list("p/")).map((o) => o.key),
          ["p/a", "p/b", "p/sub/c"],
        );
        assert.deepEqual(
          (await s.list("zzz/")).map((o) => o.key),
          [],
        );
      }));

    it("rejects unsafe keys on every operation", () =>
      withStorage(async (s) => {
        for (const key of ["../etc/passwd", "a/../../b", "/abs", "a//b", "a\\b", "a/\0b", ""]) {
          await assert.rejects(s.put(key, bytes("x")), `put ${JSON.stringify(key)}`);
          await assert.rejects(s.get(key), `get ${JSON.stringify(key)}`);
          await assert.rejects(s.delete(key), `delete ${JSON.stringify(key)}`);
        }
        await assert.rejects(s.list("../"));
      }));

    it("issues an upload target with an expiry", () =>
      withStorage(async (s) => {
        const t = await s.createUploadTarget({ key: "quarantine/o/u/f.png", contentType: "image/png", sizeBytes: 1024, expiresInSeconds: 60 });
        assert.match(t.url, /^https?:\/\//);
        assert.ok(t.expiresAt.getTime() > Date.now());
      }));
  });
}

// ---------------------------------------------------------------- JobQueue
export function queueContract(name: string, factory: (clock: { now: Date }) => Promise<{ queue: JobQueue; cleanup(): Promise<void> }>): void {
  describe(`JobQueue contract: ${name}`, () => {
    const setup = async () => {
      const clock = { now: new Date("2026-01-01T00:00:00Z") };
      const made = await factory(clock);
      return { ...made, clock };
    };

    it("delivers a job once with attempt 1 and removes it after complete", async () => {
      const { queue, cleanup } = await setup();
      try {
        await queue.enqueue({ name: "t", payload: { a: 1 } });
        const [job, ...rest] = await queue.claim(10, 1000);
        assert.equal(rest.length, 0);
        assert.deepEqual(job?.payload, { a: 1 });
        assert.equal(job?.attempt, 1);
        await queue.complete(job!.id);
        assert.equal((await queue.claim(10, 1000)).length, 0);
      } finally {
        await cleanup();
      }
    });

    it("does not hand a leased job to a second consumer", async () => {
      const { queue, cleanup } = await setup();
      try {
        await queue.enqueue({ name: "t", payload: 1 });
        assert.equal((await queue.claim(10, 60_000)).length, 1);
        assert.equal((await queue.claim(10, 60_000)).length, 0);
      } finally {
        await cleanup();
      }
    });

    it("redelivers after the lease expires", async () => {
      const { queue, clock, cleanup } = await setup();
      try {
        await queue.enqueue({ name: "t", payload: 1 });
        await queue.claim(1, 1000);
        clock.now = new Date(clock.now.getTime() + 2000);
        const again = await queue.claim(1, 1000);
        assert.equal(again.length, 1);
        assert.equal(again[0]?.attempt, 2);
      } finally {
        await cleanup();
      }
    });

    it("extends a running lease, but not an expired or completed one", async () => {
      const { queue, clock, cleanup } = await setup();
      try {
        await queue.enqueue({ name: "t", payload: 1 });
        const [job] = await queue.claim(1, 1000);
        clock.now = new Date(clock.now.getTime() + 800);
        assert.equal(await queue.extendLease(job!.id, 1000), true);
        clock.now = new Date(clock.now.getTime() + 800);
        assert.equal((await queue.claim(1, 1000)).length, 0, "the extended lease is still held");
        clock.now = new Date(clock.now.getTime() + 2000);
        assert.equal(await queue.extendLease(job!.id, 1000), false, "an expired lease cannot be extended");
        const [again] = await queue.claim(1, 1000);
        await queue.complete(again!.id);
        assert.equal(await queue.extendLease(again!.id, 1000), false);
      } finally {
        await cleanup();
      }
    });

    it("deduplicates by idempotency key, including after completion", async () => {
      const { queue, cleanup } = await setup();
      try {
        const first = await queue.enqueue({ name: "t", payload: 1, idempotencyKey: "k" });
        const dup = await queue.enqueue({ name: "t", payload: 1, idempotencyKey: "k" });
        assert.equal(first.deduplicated, false);
        assert.equal(dup.deduplicated, true);
        assert.equal(dup.id, first.id);
        const [job] = await queue.claim(5, 1000);
        await queue.complete(job!.id);
        assert.equal((await queue.enqueue({ name: "t", payload: 1, idempotencyKey: "k" })).deduplicated, true);
        assert.equal((await queue.claim(5, 1000)).length, 0);
      } finally {
        await cleanup();
      }
    });

    it("respects runAt", async () => {
      const { queue, clock, cleanup } = await setup();
      try {
        await queue.enqueue({ name: "t", payload: 1, runAt: new Date(clock.now.getTime() + 5000) });
        assert.equal((await queue.claim(5, 1000)).length, 0);
        clock.now = new Date(clock.now.getTime() + 5000);
        assert.equal((await queue.claim(5, 1000)).length, 1);
      } finally {
        await cleanup();
      }
    });

    it("retries failures with retryAt, then stops after maxAttempts", async () => {
      const { queue, clock, cleanup } = await setup();
      try {
        await queue.enqueue({ name: "t", payload: 1, maxAttempts: 2 });
        const [a] = await queue.claim(1, 1000);
        await queue.fail(a!.id, "boom", { retryAt: new Date(clock.now.getTime() + 1000) });
        assert.equal((await queue.claim(1, 1000)).length, 0);
        clock.now = new Date(clock.now.getTime() + 1000);
        const [b] = await queue.claim(1, 1000);
        assert.equal(b?.attempt, 2);
        await queue.fail(b!.id, "boom again");
        clock.now = new Date(clock.now.getTime() + 3_600_000);
        assert.equal((await queue.claim(1, 1000)).length, 0, "dead jobs are never redelivered");
      } finally {
        await cleanup();
      }
    });

    it("permanent failure skips remaining attempts", async () => {
      const { queue, cleanup } = await setup();
      try {
        await queue.enqueue({ name: "t", payload: 1, maxAttempts: 5 });
        const [a] = await queue.claim(1, 1000);
        await queue.fail(a!.id, "rejected", { permanent: true });
        assert.equal((await queue.claim(1, 1000)).length, 0);
      } finally {
        await cleanup();
      }
    });

    it("JobWorker: runs handlers, retries with backoff, kills permanent errors and unknown names", async () => {
      const { queue, clock, cleanup } = await setup();
      try {
        const seen: string[] = [];
        let flaky = 0;
        const worker = new JobWorker({
          queue,
          now: () => clock.now,
          backoffMs: () => 1000,
          handlers: {
            ok: async (j) => void seen.push(`ok:${String(j.payload)}`),
            flaky: async () => {
              if (++flaky < 2) throw new Error("transient");
              seen.push("flaky:done");
            },
            bad: async () => {
              throw new PermanentJobError("nope");
            },
          },
        });
        await queue.enqueue({ name: "ok", payload: "x" });
        await queue.enqueue({ name: "flaky", payload: null });
        await queue.enqueue({ name: "bad", payload: null });
        await queue.enqueue({ name: "unknown", payload: null });
        assert.equal(await worker.runOnce(), 4);
        assert.deepEqual(seen, ["ok:x"]);
        clock.now = new Date(clock.now.getTime() + 1000);
        assert.equal(await worker.runOnce(), 1, "only the flaky job is retried");
        assert.deepEqual(seen, ["ok:x", "flaky:done"]);
        clock.now = new Date(clock.now.getTime() + 3_600_000);
        assert.equal(await worker.runOnce(), 0);
      } finally {
        await cleanup();
      }
    });
  });
}

// ---------------------------------------------------------------- MalwareScanner
/** `eicar` must be bytes the adapter under test reports as infected (the EICAR test file for real scanners). */
export function scannerContract(
  name: string,
  factory: () => Promise<{ scanner: MalwareScanner; infected: Uint8Array | null; cleanup(): Promise<void> }>,
): void {
  describe(`MalwareScanner contract: ${name}`, () => {
    it("reports ordinary content as clean", async () => {
      const { scanner, cleanup } = await factory();
      try {
        assert.deepEqual(await scanner.scan({ filename: "a.txt", bytes: bytes("hello world") }), { status: "clean" });
      } finally {
        await cleanup();
      }
    });

    it("reports a known-bad sample as infected (skipped for scanners that cannot detect)", async (t) => {
      const { scanner, infected, cleanup } = await factory();
      try {
        if (!infected) return t.skip("adapter does not detect malware");
        const v = await scanner.scan({ filename: "eicar.com", bytes: infected });
        assert.equal(v.status, "infected");
      } finally {
        await cleanup();
      }
    });
  });
}

// ---------------------------------------------------------------- Cache
export function cacheContract(name: string, factory: (clock: { now: number }) => Promise<{ cache: Cache; cleanup(): Promise<void> }>): void {
  describe(`Cache contract: ${name}`, () => {
    it("get/set/delete", async () => {
      const clock = { now: 1_000_000 };
      const { cache, cleanup } = await factory(clock);
      try {
        assert.equal(await cache.get("k"), undefined);
        await cache.set("k", { a: [1, 2] });
        assert.deepEqual(await cache.get("k"), { a: [1, 2] });
        await cache.delete("k");
        assert.equal(await cache.get("k"), undefined);
      } finally {
        await cleanup();
      }
    });

    it("expires by ttl", async () => {
      const clock = { now: 1_000_000 };
      const { cache, cleanup } = await factory(clock);
      try {
        await cache.set("k", 1, { ttlSeconds: 10 });
        clock.now += 9_000;
        assert.equal(await cache.get("k"), 1);
        clock.now += 1_000;
        assert.equal(await cache.get("k"), undefined);
      } finally {
        await cleanup();
      }
    });

    it("invalidates by tag only", async () => {
      const clock = { now: 1_000_000 };
      const { cache, cleanup } = await factory(clock);
      try {
        await cache.set("a", 1, { tags: ["site:1"] });
        await cache.set("b", 2, { tags: ["site:2"] });
        await cache.invalidateTag("site:1");
        assert.equal(await cache.get("a"), undefined);
        assert.equal(await cache.get("b"), 2);
      } finally {
        await cleanup();
      }
    });

    it("does not alias stored objects", async () => {
      const clock = { now: 1_000_000 };
      const { cache, cleanup } = await factory(clock);
      try {
        const v = { n: 1 };
        await cache.set("k", v);
        v.n = 2;
        assert.deepEqual(await cache.get("k"), { n: 1 });
      } finally {
        await cleanup();
      }
    });
  });
}

// ---------------------------------------------------------------- AuthProvider
export function authContract(
  name: string,
  factory: (clock: { now: Date }) => Promise<{
    auth: AuthProvider;
    /** Returns the most recent token delivered to `email` (verification or reset). */
    lastToken(email: string): string;
    cleanup(): Promise<void>;
  }>,
): void {
  describe(`AuthProvider contract: ${name}`, () => {
    const PW = "correct horse battery staple";
    const setup = async () => {
      const clock = { now: new Date("2026-01-01T00:00:00Z") };
      return { ...(await factory(clock)), clock };
    };

    it("sign up, verify, sign in, read session, sign out", async () => {
      const { auth, lastToken, cleanup } = await setup();
      try {
        const up = await auth.signUp({ email: "Ada@Example.com", password: PW });
        assert.ok(up.ok);
        assert.equal(up.value.email, "ada@example.com");
        assert.equal(up.value.emailVerified, false);

        const early = await auth.signIn({ email: "ada@example.com", password: PW });
        assert.ok(!early.ok && early.error.code === "email_not_verified");

        const verified = await auth.verifyEmail(lastToken("ada@example.com"));
        assert.ok(verified.ok && verified.value.emailVerified);

        const inn = await auth.signIn({ email: "ada@example.com", password: PW });
        assert.ok(inn.ok);
        const session = await auth.getSession(inn.value.token);
        assert.equal(session?.user.email, "ada@example.com");

        await auth.signOut(inn.value.token);
        assert.equal(await auth.getSession(inn.value.token), null);
      } finally {
        await cleanup();
      }
    });

    it("rejects weak passwords, bad emails, and duplicate accounts", async () => {
      const { auth, cleanup } = await setup();
      try {
        const weak = await auth.signUp({ email: "a@example.com", password: "short" });
        assert.ok(!weak.ok && weak.error.code === "invalid_input");
        const bad = await auth.signUp({ email: "not-an-email", password: PW });
        assert.ok(!bad.ok && bad.error.code === "invalid_input");
        assert.ok((await auth.signUp({ email: "a@example.com", password: PW })).ok);
        const dup = await auth.signUp({ email: "A@example.com", password: PW });
        assert.ok(!dup.ok && dup.error.code === "email_taken");
      } finally {
        await cleanup();
      }
    });

    it("gives the same error for wrong password and unknown account", async () => {
      const { auth, lastToken, cleanup } = await setup();
      try {
        await auth.signUp({ email: "a@example.com", password: PW });
        await auth.verifyEmail(lastToken("a@example.com"));
        const wrong = await auth.signIn({ email: "a@example.com", password: "wrong password here" });
        const unknown = await auth.signIn({ email: "nobody@example.com", password: "wrong password here" });
        assert.ok(!wrong.ok && !unknown.ok);
        assert.deepEqual(wrong.error, unknown.error);
        assert.equal(wrong.error.code, "invalid_credentials");
      } finally {
        await cleanup();
      }
    });

    it("resending verification sends a new link only to unverified accounts", async () => {
      const { auth, lastToken, cleanup } = await setup();
      try {
        const mail = `resend-${Math.random().toString(36).slice(2, 10)}@example.com`;
        await auth.signUp({ email: mail, password: PW });
        const first = lastToken(mail);
        await auth.resendVerification(mail);
        const second = lastToken(mail);
        assert.notEqual(second, first);
        assert.ok((await auth.verifyEmail(second)).ok);
        await auth.resendVerification(mail);
        assert.equal(lastToken(mail), second, "verified accounts get no new link");
        await auth.resendVerification("nobody@example.com"); // resolves without revealing anything
      } finally {
        await cleanup();
      }
    });

    it("verification tokens are single-use", async () => {
      const { auth, lastToken, cleanup } = await setup();
      try {
        await auth.signUp({ email: "a@example.com", password: PW });
        const token = lastToken("a@example.com");
        assert.ok((await auth.verifyEmail(token)).ok);
        const again = await auth.verifyEmail(token);
        assert.ok(!again.ok && again.error.code === "invalid_token");
        assert.ok(!(await auth.verifyEmail("garbage")).ok);
      } finally {
        await cleanup();
      }
    });

    it("sessions expire", async () => {
      const { auth, lastToken, clock, cleanup } = await setup();
      try {
        await auth.signUp({ email: "a@example.com", password: PW });
        await auth.verifyEmail(lastToken("a@example.com"));
        const inn = await auth.signIn({ email: "a@example.com", password: PW });
        assert.ok(inn.ok);
        clock.now = new Date(clock.now.getTime() + 365 * 24 * 3600 * 1000);
        assert.equal(await auth.getSession(inn.value.token), null);
      } finally {
        await cleanup();
      }
    });

    it("password reset changes the password, ends sessions, and the token is single-use", async () => {
      const { auth, lastToken, cleanup } = await setup();
      try {
        await auth.signUp({ email: "a@example.com", password: PW });
        await auth.verifyEmail(lastToken("a@example.com"));
        const inn = await auth.signIn({ email: "a@example.com", password: PW });
        assert.ok(inn.ok);

        await auth.requestPasswordReset("a@example.com");
        const token = lastToken("a@example.com");
        const weak = await auth.resetPassword({ token, newPassword: "short" });
        assert.ok(!weak.ok && weak.error.code === "invalid_input");
        const done = await auth.resetPassword({ token, newPassword: "a brand new passphrase" });
        assert.ok(done.ok);
        assert.equal(await auth.getSession(inn.value.token), null);
        assert.ok(!(await auth.signIn({ email: "a@example.com", password: PW })).ok);
        assert.ok((await auth.signIn({ email: "a@example.com", password: "a brand new passphrase" })).ok);
        assert.ok(!(await auth.resetPassword({ token, newPassword: "yet another passphrase" })).ok);
      } finally {
        await cleanup();
      }
    });

    it("password reset request for an unknown email resolves without error", async () => {
      const { auth, cleanup } = await setup();
      try {
        await auth.requestPasswordReset("ghost@example.com");
        await auth.requestPasswordReset("not an email");
      } finally {
        await cleanup();
      }
    });
  });
}

// ---------------------------------------------------------------- RateLimiter

/** `usesInjectedClock: false` for limiters that use their backend's clock (e.g. Postgres now()): the window-reset check is skipped. */
export function rateLimiterContract(
  name: string,
  factory: (clock: { now: number }) => Promise<{ limiter: RateLimiter; cleanup(): Promise<void>; usesInjectedClock?: boolean }>,
): void {
  describe(`RateLimiter contract: ${name}`, () => {
    it("allows up to the limit in a window, then refuses; keys are independent; the window resets", async () => {
      const clock = { now: 1_000_000 };
      const { limiter, cleanup, usesInjectedClock = true } = await factory(clock);
      const key = `k-${Math.random().toString(36).slice(2)}`;
      try {
        for (let i = 0; i < 3; i++) assert.equal(await limiter.hit(key, 3, 60), true, `attempt ${i + 1}`);
        assert.equal(await limiter.hit(key, 3, 60), false);
        assert.equal(await limiter.hit(`${key}-other`, 3, 60), true);
        if (!usesInjectedClock) return;
        clock.now += 61_000;
        assert.equal(await limiter.hit(key, 3, 60), true, "a new window starts");
      } finally {
        await cleanup();
      }
    });
  });
}

// ---------------------------------------------------------------- LocalAuthProvider extras (any AuthStore)

export function localAuthStoreContract(name: string, factory: () => Promise<{ store: AuthStore; cleanup(): Promise<void> }>): void {
  describe(`LocalAuthProvider extras on ${name}`, () => {
    const PW = "correct horse battery staple";
    const setup = async () => {
      const made = await factory();
      const email = new MemoryEmailSender();
      const auth = new LocalAuthProvider({ store: made.store, email, appBaseUrl: "http://localhost", scryptN: 2 ** 10, requireVerifiedEmail: false });
      return { ...made, auth };
    };
    const unique = () => `x${Math.random().toString(36).slice(2, 10)}@example.com`;

    it("external sign-in creates a verified account once, then finds it by subject", async () => {
      const { auth, cleanup } = await setup();
      try {
        const mail = unique();
        const sub = `sub-${Math.random()}`;
        const a = await auth.signInExternal({ provider: "google", subject: sub, email: mail, emailVerified: true });
        const b = await auth.signInExternal({ provider: "google", subject: sub, email: mail, emailVerified: true });
        assert.ok(a.ok && b.ok);
        assert.equal(a.value.session.user.id, b.value.session.user.id);
        assert.equal(a.value.session.user.emailVerified, true);
        const pw = await auth.signIn({ email: mail, password: PW });
        assert.ok(!pw.ok, "external accounts have no local password");
      } finally {
        await cleanup();
      }
    });

    it("external sign-in links an existing account with the same verified email; unverified emails are refused", async () => {
      const { auth, cleanup } = await setup();
      try {
        const mail = unique();
        const up = await auth.signUp({ email: mail, password: PW });
        assert.ok(up.ok);
        const linked = await auth.signInExternal({ provider: "oidc", subject: "s-1", email: mail.toUpperCase(), emailVerified: true });
        assert.ok(linked.ok && linked.value.session.user.id === up.value.id);
        if (!up.value.emailVerified) {
          // Whoever registered an unverified address first loses the password: the provider proved the mailbox owner.
          assert.ok(!(await auth.signIn({ email: mail, password: PW })).ok, "password of an unverified pre-registered account is revoked");
        }
        const other = await auth.signInExternal({ provider: "oidc", subject: "s-other", email: mail, emailVerified: true });
        assert.ok(!other.ok, "an account linked to one identity is not re-linked to another by email");
        assert.ok(!(await auth.signInExternal({ provider: "oidc", subject: "s-2", email: unique(), emailVerified: false })).ok);
        assert.ok(!(await auth.signInExternal({ provider: "bad provider!", subject: "s", email: unique(), emailVerified: true })).ok);
      } finally {
        await cleanup();
      }
    });

    it("password change requires the current password and signs out other sessions only", async () => {
      const { auth, cleanup } = await setup();
      try {
        const mail = unique();
        await auth.signUp({ email: mail, password: PW });
        const a = await auth.signIn({ email: mail, password: PW, userAgent: "Browser A" });
        const b = await auth.signIn({ email: mail, password: PW, userAgent: "Browser B" });
        assert.ok(a.ok && b.ok);
        const sessions = await auth.listSessions(a.value.token);
        assert.equal(sessions.length, 2);
        assert.equal(sessions.filter((s) => s.current).length, 1);
        assert.ok(sessions.some((s) => s.userAgent === "Browser B"));
        assert.ok(!(await auth.changePassword({ token: a.value.token, currentPassword: "wrong password!!", newPassword: "another passphrase" })).ok);
        assert.ok(!(await auth.changePassword({ token: a.value.token, currentPassword: PW, newPassword: "short" })).ok);
        assert.ok((await auth.changePassword({ token: a.value.token, currentPassword: PW, newPassword: "another passphrase" })).ok);
        assert.ok(await auth.getSession(a.value.token), "current session survives");
        assert.equal(await auth.getSession(b.value.token), null, "other sessions end");
        assert.ok((await auth.signIn({ email: mail, password: "another passphrase" })).ok);
      } finally {
        await cleanup();
      }
    });

    it("sign out other sessions keeps the current one", async () => {
      const { auth, cleanup } = await setup();
      try {
        const mail = unique();
        await auth.signUp({ email: mail, password: PW });
        const a = await auth.signIn({ email: mail, password: PW });
        const b = await auth.signIn({ email: mail, password: PW });
        assert.ok(a.ok && b.ok);
        await auth.signOutOtherSessions(b.value.token);
        assert.equal(await auth.getSession(a.value.token), null);
        assert.ok(await auth.getSession(b.value.token));
      } finally {
        await cleanup();
      }
    });
  });
}
