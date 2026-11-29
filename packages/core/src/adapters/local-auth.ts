import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { err, ok, type Result } from "../result.ts";
import type { AuthErrorCode, AuthProvider, AuthSession, AuthUser } from "../ports/auth.ts";
import type { EmailSender } from "../ports/email.ts";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;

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
  createSession(s: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void>;
  findSession(tokenHash: string): Promise<{ userId: string; expiresAt: Date } | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsForUser(userId: string): Promise<void>;
  createToken(t: { tokenHash: string; userId: string; purpose: TokenPurpose; expiresAt: Date }): Promise<void>;
  /** Atomically deletes and returns the token owner if the token exists, matches purpose, and is unexpired. */
  consumeToken(tokenHash: string, purpose: TokenPurpose, now: Date): Promise<string | null>;
}

export class MemoryAuthStore implements AuthStore {
  readonly #users = new Map<string, StoredUser>();
  readonly #sessions = new Map<string, { userId: string; expiresAt: Date }>();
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
  async createSession(s: { tokenHash: string; userId: string; expiresAt: Date }) {
    this.#sessions.set(s.tokenHash, { userId: s.userId, expiresAt: s.expiresAt });
  }
  async findSession(tokenHash: string) {
    return this.#sessions.get(tokenHash) ?? null;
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

  async signIn(input: { email: string; password: string }) {
    const email = normalizeEmail(input.email);
    const stored = email ? await this.#o.store.findUserByEmail(email) : null;
    const passwordOk = await verifyPassword(typeof input.password === "string" ? input.password : "", stored?.passwordHash ?? (await this.#dummyHash));
    if (!stored || !passwordOk) return err("invalid_credentials", "Invalid email or password");
    if (this.#o.requireVerifiedEmail && !stored.emailVerifiedAt) return err("email_not_verified", "Verify your email before signing in");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.#o.now().getTime() + this.#o.sessionTtlMs);
    await this.#o.store.createSession({ tokenHash: sha256(token), userId: stored.id, expiresAt });
    return ok({ token, session: { user: toUser(stored), expiresAt } satisfies AuthSession });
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
