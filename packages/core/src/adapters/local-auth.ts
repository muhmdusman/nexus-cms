import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { err, ok, type Result } from "../result.ts";
import type { AuthErrorCode, AuthProvider, AuthSession, AuthUser } from "../ports/auth.ts";
import type { EmailSender } from "../ports/email.ts";

const scryptAsync = promisify(scrypt) as (
  pw: string,
  salt: Buffer,
  keylen: number,
  opts: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

export type TokenPurpose = "verify_email" | "reset_password";

export interface StoredUser {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
  passwordHash: string;
}

/** Persistence needed by LocalAuthProvider. Postgres implementation lives with the database adapter. */
export interface AuthStore {
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(id: string): Promise<StoredUser | null>;
  /** Must fail (return false) if the email already exists. Comparison is case-insensitive. */
  createUser(user: StoredUser): Promise<boolean>;
  updateUser(id: string, patch: Partial<Pick<StoredUser, "emailVerifiedAt" | "passwordHash">>): Promise<void>;
  createSession(s: { tokenHash: string; userId: string; expiresAt: Date; userAgent?: string | null }): Promise<void>;
  findSession(tokenHash: string): Promise<{ userId: string; expiresAt: Date } | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsForUser(userId: string): Promise<void>;
  createToken(t: { tokenHash: string; userId: string; purpose: TokenPurpose; expiresAt: Date }): Promise<void>;
  /** Atomically deletes and returns the token owner if the token exists, matches purpose, and is unexpired. */
  consumeToken(tokenHash: string, purpose: TokenPurpose, now: Date): Promise<string | null>;
  findUserByExternal(provider: string, subject: string): Promise<StoredUser | null>;
  /** Creates a user that signs in through an external identity provider (no local password). False if the email exists. */
  createExternalUser(user: { id: string; email: string; emailVerifiedAt: Date; provider: string; subject: string }): Promise<boolean>;
  /** Links an external identity to a user that has none yet. Returns false when the user is already linked. */
  linkExternal(userId: string, provider: string, subject: string): Promise<boolean>;
  listSessions(userId: string): Promise<StoredSession[]>;
  deleteSessionsForUserExcept(userId: string, keepTokenHash: string): Promise<void>;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
  userAgent: string | null;
  /** Last time the session was used (updated at most every few minutes); null when never recorded. */
  lastSeenAt?: Date | null;
}

export class MemoryAuthStore implements AuthStore {
  readonly #users = new Map<string, StoredUser>();
  readonly #external = new Map<string, string>();
  readonly #sessions = new Map<string, { userId: string; expiresAt: Date; createdAt: Date; userAgent: string | null; lastSeenAt?: Date }>();
  readonly #tokens = new Map<string, { userId: string; purpose: TokenPurpose; expiresAt: Date }>();

  async findUserByEmail(email: string) {
    const e = email.toLowerCase();
    return [...this.#users.values()].find((u) => u.email.toLowerCase() === e) ?? null;
  }
  async findUserById(id: string) {
    return this.#users.get(id) ?? null;
  }
  async createUser(user: StoredUser) {
    if (await this.findUserByEmail(user.email)) return false;
    this.#users.set(user.id, { ...user });
    return true;
  }
  async updateUser(id: string, patch: Partial<Pick<StoredUser, "emailVerifiedAt" | "passwordHash">>) {
    const u = this.#users.get(id);
    if (u) Object.assign(u, patch);
  }
  async createSession(s: { tokenHash: string; userId: string; expiresAt: Date; userAgent?: string | null }) {
    this.#sessions.set(s.tokenHash, { userId: s.userId, expiresAt: s.expiresAt, createdAt: new Date(), userAgent: s.userAgent ?? null });
  }
  async findSession(tokenHash: string) {
    const s = this.#sessions.get(tokenHash);
    if (s) s.lastSeenAt = new Date();
    return s ?? null;
  }
  async deleteSession(tokenHash: string) {
    this.#sessions.delete(tokenHash);
  }
  async deleteSessionsForUser(userId: string) {
    for (const [k, v] of this.#sessions) if (v.userId === userId) this.#sessions.delete(k);
  }
  async createToken(t: { tokenHash: string; userId: string; purpose: TokenPurpose; expiresAt: Date }) {
    this.#tokens.set(t.tokenHash, { userId: t.userId, purpose: t.purpose, expiresAt: t.expiresAt });
  }
  async consumeToken(tokenHash: string, purpose: TokenPurpose, now: Date) {
    const t = this.#tokens.get(tokenHash);
    if (!t || t.purpose !== purpose) return null;
    this.#tokens.delete(tokenHash);
    return t.expiresAt > now ? t.userId : null;
  }
  async findUserByExternal(provider: string, subject: string) {
    const id = this.#external.get(`${provider}\n${subject}`);
    return id ? (this.#users.get(id) ?? null) : null;
  }
  async createExternalUser(u: { id: string; email: string; emailVerifiedAt: Date; provider: string; subject: string }) {
    if (!(await this.createUser({ id: u.id, email: u.email, emailVerifiedAt: u.emailVerifiedAt, passwordHash: "" }))) return false;
    this.#external.set(`${u.provider}\n${u.subject}`, u.id);
    return true;
  }
  async linkExternal(userId: string, provider: string, subject: string) {
    if ([...this.#external.values()].includes(userId)) return false;
    this.#external.set(`${provider}\n${subject}`, userId);
    return true;
  }
  async listSessions(userId: string) {
    return [...this.#sessions.entries()].filter(([, v]) => v.userId === userId).map(([tokenHash, v]) => ({ tokenHash, ...v }));
  }
  async deleteSessionsForUserExcept(userId: string, keep: string) {
    for (const [k, v] of this.#sessions) if (v.userId === userId && k !== keep) this.#sessions.delete(k);
  }
}

export interface LocalAuthOptions {
  store: AuthStore;
  email: EmailSender;
  /** Origin used to build links in emails. */
  appBaseUrl: string;
  sessionTtlMs?: number;
  /** If true, signIn fails until the email is verified. Default true. */
  requireVerifiedEmail?: boolean;
  /** scrypt cost (power of two). Lower only in tests. */
  scryptN?: number;
  now?: () => Date;
}

const MIN_PASSWORD = 12;
const MAX_PASSWORD = 256;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Password-based auth with server-side sessions. Tokens are random and stored only as SHA-256 hashes. */
export class LocalAuthProvider implements AuthProvider {
  readonly #o: Required<LocalAuthOptions>;
  readonly #dummyHash: Promise<string>;

  constructor(options: LocalAuthOptions) {
    this.#o = {
      sessionTtlMs: 14 * 24 * 3600 * 1000,
      requireVerifiedEmail: true,
      scryptN: 2 ** 15,
      now: () => new Date(),
      ...options,
    };
    // Used to spend equal time when the account does not exist.
    this.#dummyHash = hashPassword(randomBytes(16).toString("hex"), this.#o.scryptN);
  }

  async signUp(input: { email: string; password: string }): Promise<Result<AuthUser, AuthErrorCode>> {
    const email = normalizeEmail(input.email);
    if (!email) return err("invalid_input", "Enter a valid email address");
    if (!validPassword(input.password)) return err("invalid_input", `Password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`);
    const user: StoredUser = {
      id: randomUUID(),
      email,
      emailVerifiedAt: null,
      passwordHash: await hashPassword(input.password, this.#o.scryptN),
    };
    if (!(await this.#o.store.createUser(user))) return err("email_taken", "An account with this email already exists");
    await this.#sendToken(user, "verify_email", 24 * 3600 * 1000);
    return ok(toUser(user));
  }

  async signIn(input: { email: string; password: string; userAgent?: string | null }) {
    const email = normalizeEmail(input.email);
    const stored = email ? await this.#o.store.findUserByEmail(email) : null;
    const passwordOk = await verifyPassword(typeof input.password === "string" ? input.password : "", stored?.passwordHash ?? (await this.#dummyHash));
    if (!stored || !passwordOk) return err("invalid_credentials", "Invalid email or password");
    if (this.#o.requireVerifiedEmail && !stored.emailVerifiedAt) return err("email_not_verified", "Verify your email before signing in");
    return ok(await this.#startSession(stored, input.userAgent ?? null));
  }

  async #startSession(user: StoredUser, userAgent: string | null): Promise<{ token: string; session: AuthSession }> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.#o.now().getTime() + this.#o.sessionTtlMs);
    await this.#o.store.createSession({ tokenHash: sha256(token), userId: user.id, expiresAt, userAgent: userAgent?.slice(0, 300) ?? null });
    return { token, session: { user: toUser(user), expiresAt } };
  }

  /**
   * Signs in a person authenticated by an external identity provider (OIDC). Only verified email addresses are
   * accepted. An existing account with the same email is linked (the provider has proven control of the mailbox) unless
   * it is already linked to another identity. Linking an account whose email was never verified revokes its password
   * and sessions. Otherwise a new account without a local password is created.
   */
  async signInExternal(input: {
    provider: string;
    subject: string;
    email: string;
    emailVerified: boolean;
    userAgent?: string | null;
  }): Promise<Result<{ token: string; session: AuthSession }, AuthErrorCode>> {
    if (!input.emailVerified) return err("email_not_verified", "Your identity provider has not verified this email address");
    const email = normalizeEmail(input.email);
    if (!email || !input.subject || input.subject.length > 255 || !/^[a-z0-9_-]{1,40}$/.test(input.provider))
      return err("invalid_input", "The identity provider returned incomplete details");
    let user = await this.#o.store.findUserByExternal(input.provider, input.subject);
    if (!user) {
      const existing = await this.#o.store.findUserByEmail(email);
      if (existing) {
        // An account that is already linked to another identity is never re-linked by email.
        if (!(await this.#o.store.linkExternal(existing.id, input.provider, input.subject))) {
          return err("email_taken", "This account is linked to a different sign-in. Sign in the way you did before.");
        }
        if (!existing.emailVerifiedAt) {
          // Nobody proved control of this mailbox before; the identity provider now has. Whoever registered it
          // first may not be its owner (pre-registration takeover), so their password and sessions are revoked.
          await this.#o.store.updateUser(existing.id, { emailVerifiedAt: this.#o.now(), passwordHash: "" });
          await this.#o.store.deleteSessionsForUser(existing.id);
          user = { ...existing, emailVerifiedAt: this.#o.now(), passwordHash: "" };
        } else {
          user = existing;
        }
      } else {
        const id = randomUUID();
        if (!(await this.#o.store.createExternalUser({ id, email, emailVerifiedAt: this.#o.now(), provider: input.provider, subject: input.subject })))
          return err("email_taken", "An account with this email already exists");
        user = (await this.#o.store.findUserById(id))!;
      }
    }
    return ok(await this.#startSession(user, input.userAgent ?? null));
  }

  /** Changes the password of the signed-in user and signs out every other session. */
  async changePassword(input: { token: string; currentPassword: string; newPassword: string }): Promise<Result<AuthUser, AuthErrorCode>> {
    const session = await this.getSession(input.token);
    if (!session) return err("invalid_token", "Your session has expired. Sign in again.");
    const user = await this.#o.store.findUserById(session.user.id);
    if (!user) return err("invalid_token", "Your session has expired. Sign in again.");
    // Accounts created through an identity provider have no password yet; they may set one without a current password.
    if (user.passwordHash && !(await verifyPassword(input.currentPassword, user.passwordHash)))
      return err("invalid_credentials", "The current password is not correct");
    if (!validPassword(input.newPassword)) return err("invalid_input", `Password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`);
    await this.#o.store.updateUser(user.id, { passwordHash: await hashPassword(input.newPassword, this.#o.scryptN) });
    await this.#o.store.deleteSessionsForUserExcept(user.id, sha256(input.token));
    return ok(toUser(user));
  }

  /** Sessions of the signed-in user. `id` is a short, non-secret identifier derived from the stored hash. */
  async listSessions(
    token: string,
  ): Promise<{ id: string; createdAt: Date; expiresAt: Date; lastSeenAt: Date | null; userAgent: string | null; current: boolean }[]> {
    const session = await this.getSession(token);
    if (!session) return [];
    const current = sha256(token);
    const all = await this.#o.store.listSessions(session.user.id);
    return all
      .filter((s) => s.expiresAt > this.#o.now())
      .map((s) => ({
        id: s.tokenHash.slice(0, 12),
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        lastSeenAt: s.lastSeenAt ?? null,
        userAgent: s.userAgent,
        current: s.tokenHash === current,
      }))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async signOutOtherSessions(token: string): Promise<void> {
    const session = await this.getSession(token);
    if (session) await this.#o.store.deleteSessionsForUserExcept(session.user.id, sha256(token));
  }

  async getSession(token: string): Promise<AuthSession | null> {
    if (typeof token !== "string" || token.length < 20) return null;
    const hash = sha256(token);
    const s = await this.#o.store.findSession(hash);
    if (!s) return null;
    if (s.expiresAt <= this.#o.now()) {
      await this.#o.store.deleteSession(hash);
      return null;
    }
    const user = await this.#o.store.findUserById(s.userId);
    return user ? { user: toUser(user), expiresAt: s.expiresAt } : null;
  }

  async signOut(token: string): Promise<void> {
    await this.#o.store.deleteSession(sha256(token));
  }

  async verifyEmail(token: string): Promise<Result<AuthUser, AuthErrorCode>> {
    const userId = await this.#o.store.consumeToken(sha256(token), "verify_email", this.#o.now());
    const user = userId ? await this.#o.store.findUserById(userId) : null;
    if (!user) return err("invalid_token", "This link is invalid or has expired");
    await this.#o.store.updateUser(user.id, { emailVerifiedAt: this.#o.now() });
    return ok({ ...toUser(user), emailVerified: true });
  }

  /** Sends a new verification link to an unverified account. Resolves the same way whether or not the account exists. */
  async resendVerification(email: string): Promise<void> {
    const normalized = normalizeEmail(email);
    const user = normalized ? await this.#o.store.findUserByEmail(normalized) : null;
    if (user && !user.emailVerifiedAt) await this.#sendToken(user, "verify_email", 24 * 3600 * 1000);
  }

  async requestPasswordReset(email: string): Promise<void> {
    const normalized = normalizeEmail(email);
    const user = normalized ? await this.#o.store.findUserByEmail(normalized) : null;
    if (user) await this.#sendToken(user, "reset_password", 3600 * 1000);
  }

  async resetPassword(input: { token: string; newPassword: string }): Promise<Result<AuthUser, AuthErrorCode>> {
    if (!validPassword(input.newPassword)) return err("invalid_input", `Password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`);
    const userId = await this.#o.store.consumeToken(sha256(input.token), "reset_password", this.#o.now());
    const user = userId ? await this.#o.store.findUserById(userId) : null;
    if (!user) return err("invalid_token", "This link is invalid or has expired");
    await this.#o.store.updateUser(user.id, { passwordHash: await hashPassword(input.newPassword, this.#o.scryptN) });
    await this.#o.store.deleteSessionsForUser(user.id); // a reset must end existing sessions
    return ok(toUser(user));
  }

  async #sendToken(user: StoredUser, purpose: TokenPurpose, ttlMs: number): Promise<void> {
    const token = randomBytes(32).toString("base64url");
    await this.#o.store.createToken({
      tokenHash: sha256(token),
      userId: user.id,
      purpose,
      expiresAt: new Date(this.#o.now().getTime() + ttlMs),
    });
    const path = purpose === "verify_email" ? "verify-email" : "reset-password";
    const link = `${this.#o.appBaseUrl.replace(/\/$/, "")}/auth/${path}?token=${token}`;
    await this.#o.email.send({
      to: user.email,
      subject: purpose === "verify_email" ? "Verify your email" : "Reset your password",
      text: `${purpose === "verify_email" ? "Confirm your email" : "Choose a new password"}: ${link}\n\nIf you did not request this, ignore this message.`,
    });
  }
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

function validPassword(pw: unknown): pw is string {
  return typeof pw === "string" && pw.length >= MIN_PASSWORD && pw.length <= MAX_PASSWORD;
}

function toUser(u: StoredUser): AuthUser {
  return { id: u.id, email: u.email, emailVerified: u.emailVerifiedAt !== null };
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

async function hashPassword(password: string, N: number): Promise<string> {
  const salt = randomBytes(16);
  const r = 8;
  const p = 1;
  const key = await scryptAsync(password, salt, 32, { N, r, p, maxmem: 128 * N * r * 2 });
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const N = Number(n);
  const expected = Buffer.from(hash, "base64");
  const key = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length, { N, r: Number(r), p: Number(p), maxmem: 128 * N * Number(r) * 2 });
  return key.length === expected.length && timingSafeEqual(key, expected);
}
