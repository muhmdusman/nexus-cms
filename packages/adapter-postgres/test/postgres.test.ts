import assert from "node:assert/strict";
import { describe, it } from "node:test";
import pg from "pg";
import { LocalAuthProvider, MemoryEmailSender } from "@nexus-cms/core";
import { authContract, localAuthStoreContract, queueContract, rateLimiterContract } from "@nexus-cms/core/testing";
import { PgDatabase, PostgresAuthStore, PostgresJobQueue, PostgresRateLimiter } from "../src/index.ts";

const url = process.env.DATABASE_URL;

if (!url) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("postgres adapters", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  const db = new PgDatabase({ pool });
  const U1 = "00000000-0000-0000-0000-0000000000a1";

  describe("PgDatabase", () => {
    it("asUser sets the caller identity read by RLS helpers, and the authenticated role", async () => {
      const r = await db.asUser(U1, (tx) => tx.query<{ uid: string; role: string }>("select private.current_user_id()::text as uid, current_user as role"));
      assert.deepEqual(r.rows[0], { uid: U1, role: "authenticated" });
    });

    it("asAnonymous has no identity and the anon role", async () => {
      const r = await db.asAnonymous((tx) =>
        tx.query<{ uid: string | null; role: string }>("select private.current_user_id()::text as uid, current_user as role"),
      );
      assert.deepEqual(r.rows[0], { uid: null, role: "anon" });
    });

    it("asService runs as service_role", async () => {
      const r = await db.asService((tx) => tx.query<{ role: string }>("select current_user as role"));
      assert.equal(r.rows[0]?.role, "service_role");
    });

    it("identity and role do not leak to the next use of a pooled connection", async () => {
      const singlePool = new pg.Pool({ connectionString: url, max: 1 });
      const single = new PgDatabase({ pool: singlePool });
      try {
        await single.asUser(U1, async () => {});
        const r = await single.asAnonymous((tx) => tx.query<{ uid: string | null }>("select private.current_user_id()::text as uid"));
        assert.equal(r.rows[0]?.uid, null);
      } finally {
        await singlePool.end();
      }
    });

    it("rolls back on error and rejects non-UUID user ids", async () => {
      await assert.rejects(
        db.asService(async (tx) => {
          await tx.query("insert into public.roles (key, description, rank) values ('TMP_ROLE', 'x', 999)");
          throw new Error("boom");
        }),
        /boom/,
      );
      const r = await db.asService((tx) => tx.query("select 1 from public.roles where key = 'TMP_ROLE'"));
      assert.equal(r.rowCount, 0);
      await assert.rejects(
        db.asUser("1; drop table users", async () => {}),
        /UUID/,
      );
    });

    it("RLS applies to asUser: an anonymous-looking user sees no organizations", async () => {
      const r = await db.asUser(U1, (tx) => tx.query("select * from public.organizations"));
      assert.equal(r.rowCount, 0);
    });
  });

  queueContract("postgres", async (clock) => ({
    queue: new PostgresJobQueue({ db, now: () => clock.now }),
    cleanup: async () => void (await db.asService((tx) => tx.query("delete from public.background_jobs"))),
  }));

  authContract("local auth over postgres", async (clock) => {
    const email = new MemoryEmailSender();
    const auth = new LocalAuthProvider({
      store: new PostgresAuthStore({ db }),
      email,
      appBaseUrl: "http://localhost:3000",
      scryptN: 2 ** 10,
      now: () => clock.now,
    });
    return {
      auth,
      lastToken(to) {
        const msg = [...email.sent].reverse().find((m) => m.to === to);
        const token = msg && /token=([\w-]+)/.exec(msg.text)?.[1];
        if (!token) throw new Error(`no token emailed to ${to}`);
        return token;
      },
      cleanup: async () => void (await db.asService((tx) => tx.query("delete from public.users"))),
    };
  });

  describe("PostgresAuthStore", () => {
    it("consumeToken is atomic: concurrent consumers get the token at most once", async () => {
      const store = new PostgresAuthStore({ db });
      const id = "00000000-0000-0000-0000-0000000000b1";
      await store.createUser({ id, email: "race@example.com", emailVerifiedAt: null, passwordHash: "x" });
      const now = new Date();
      await store.createToken({ tokenHash: "h1", userId: id, purpose: "reset_password", expiresAt: new Date(now.getTime() + 60_000) });
      const results = await Promise.all(Array.from({ length: 8 }, () => store.consumeToken("h1", "reset_password", now)));
      assert.equal(results.filter((r) => r === id).length, 1);
      await db.asService((tx) => tx.query("delete from public.users where id = $1", [id]));
    });

    it("findSession records when a session was last used", async () => {
      const store = new PostgresAuthStore({ db });
      const id = "00000000-0000-0000-0000-0000000000b3";
      await store.createUser({ id, email: "seen@example.com", emailVerifiedAt: null, passwordHash: "x" });
      await store.createSession({ tokenHash: "s1", userId: id, expiresAt: new Date(Date.now() + 60_000), userAgent: "Test/1.0" });
      assert.equal((await store.listSessions(id))[0]?.lastSeenAt, null);
      assert.equal((await store.findSession("s1"))?.userId, id);
      const [s] = await store.listSessions(id);
      assert.ok(s?.lastSeenAt instanceof Date);
      assert.equal(s.userAgent, "Test/1.0");
      await db.asService((tx) => tx.query("delete from public.users where id = $1", [id]));
    });

    it("rejects tokens used for a different purpose or after expiry", async () => {
      const store = new PostgresAuthStore({ db });
      const id = "00000000-0000-0000-0000-0000000000b2";
      await store.createUser({ id, email: "purpose@example.com", emailVerifiedAt: null, passwordHash: "x" });
      const now = new Date();
      await store.createToken({ tokenHash: "h2", userId: id, purpose: "verify_email", expiresAt: new Date(now.getTime() + 60_000) });
      assert.equal(await store.consumeToken("h2", "reset_password", now), null);
      assert.equal(await store.consumeToken("h2", "verify_email", new Date(now.getTime() + 120_000)), null);
      await db.asService((tx) => tx.query("delete from public.users where id = $1", [id]));
    });

    it("emails are unique case-insensitively", async () => {
      const store = new PostgresAuthStore({ db });
      const a = "00000000-0000-0000-0000-0000000000b3";
      const b = "00000000-0000-0000-0000-0000000000b4";
      assert.equal(await store.createUser({ id: a, email: "Case@Example.com", emailVerifiedAt: null, passwordHash: "x" }), true);
      assert.equal(await store.createUser({ id: b, email: "case@example.com", emailVerifiedAt: null, passwordHash: "x" }), false);
      await db.asService((tx) => tx.query("delete from public.users where id = $1", [a]));
    });
  });

  describe("PostgresJobQueue concurrency", () => {
    it("two workers never claim the same job", async () => {
      const queue = new PostgresJobQueue({ db });
      for (let i = 0; i < 20; i++) await queue.enqueue({ name: "t", payload: i });
      const batches = await Promise.all(Array.from({ length: 5 }, () => queue.claim(10, 60_000)));
      const ids = batches.flat().map((j) => j.id);
      assert.equal(ids.length, 20);
      assert.equal(new Set(ids).size, 20);
      await db.asService((tx) => tx.query("delete from public.background_jobs"));
    });
  });

  localAuthStoreContract("postgres store", async () => ({ store: new PostgresAuthStore({ db }), cleanup: async () => {} }));

  rateLimiterContract("postgres", async () => ({ limiter: new PostgresRateLimiter({ db }), cleanup: async () => {}, usesInjectedClock: false }));

  describe("PostgresRateLimiter", () => {
    it("is shared: two limiter instances count against the same budget", async () => {
      const a = new PostgresRateLimiter({ db });
      const b = new PostgresRateLimiter({ db });
      const key = `shared-${Date.now()}`;
      assert.equal(await a.hit(key, 2, 60), true);
      assert.equal(await b.hit(key, 2, 60), true);
      assert.equal(await a.hit(key, 2, 60), false);
      const results = await Promise.all(Array.from({ length: 10 }, () => b.hit(`${key}-c`, 5, 60)));
      assert.equal(results.filter(Boolean).length, 5, "concurrent hits never exceed the limit");
    });
  });

  // Close the pool after all tests so the process can exit.
  describe("teardown", () => it("closes the pool", async () => void (await pool.end())));
}
