import type { AuthStore, Database, StoredSession, StoredUser, TokenPurpose } from "@nexus-cms/core";

interface UserRow {
  id: string;
  email: string;
  email_verified_at: Date | null;
  password_hash: string | null;
}

const toUser = (r: UserRow): StoredUser => ({
  id: r.id,
  email: r.email,
  emailVerifiedAt: r.email_verified_at,
  // Externally managed accounts have no local password; an empty hash never verifies.
  passwordHash: r.password_hash ?? "",
});

/** Persistence for LocalAuthProvider in public.users, public.auth_sessions and public.auth_tokens. */
export class PostgresAuthStore implements AuthStore {
  readonly #db: Database;

  constructor(options: { db: Database }) {
    this.#db = options.db;
  }

  findUserByEmail(email: string): Promise<StoredUser | null> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query<UserRow>(`select id, email, email_verified_at, password_hash from public.users where email = $1`, [email]);
      return r.rows[0] ? toUser(r.rows[0]) : null;
    });
  }

  findUserById(id: string): Promise<StoredUser | null> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query<UserRow>(`select id, email, email_verified_at, password_hash from public.users where id = $1`, [id]);
      return r.rows[0] ? toUser(r.rows[0]) : null;
    });
  }

  createUser(user: StoredUser): Promise<boolean> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query(
        `insert into public.users (id, email, email_verified_at, password_hash) values ($1, $2, $3, $4)
         on conflict (email) do nothing`,
        [user.id, user.email, user.emailVerifiedAt, user.passwordHash],
      );
      return r.rowCount === 1;
    });
  }

  async updateUser(id: string, patch: Partial<Pick<StoredUser, "emailVerifiedAt" | "passwordHash">>): Promise<void> {
    await this.#db.asService((tx) =>
      tx.query(
        `update public.users
            set email_verified_at = case when $2::boolean then $3 else email_verified_at end,
                password_hash = case when $4::boolean then $5 else password_hash end
          where id = $1`,
        [id, "emailVerifiedAt" in patch, patch.emailVerifiedAt ?? null, "passwordHash" in patch, patch.passwordHash ?? null],
      ),
    );
  }

  async createSession(s: { tokenHash: string; userId: string; expiresAt: Date; userAgent?: string | null }): Promise<void> {
    await this.#db.asService((tx) =>
      tx.query(`insert into public.auth_sessions (token_hash, user_id, expires_at, user_agent) values ($1, $2, $3, $4)`, [
        s.tokenHash,
        s.userId,
        s.expiresAt,
        s.userAgent?.slice(0, 300) ?? null,
      ]),
    );
  }

  findUserByExternal(provider: string, subject: string): Promise<StoredUser | null> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query<UserRow>(
        `select id, email, email_verified_at, password_hash from public.users where external_provider = $1 and external_subject = $2`,
        [provider, subject],
      );
      return r.rows[0] ? toUser(r.rows[0]) : null;
    });
  }

  createExternalUser(u: { id: string; email: string; emailVerifiedAt: Date; provider: string; subject: string }): Promise<boolean> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query(
        `insert into public.users (id, email, email_verified_at, external_provider, external_subject) values ($1, $2, $3, $4, $5) on conflict (email) do nothing`,
        [u.id, u.email, u.emailVerifiedAt, u.provider, u.subject],
      );
      return r.rowCount === 1;
    });
  }

  async linkExternal(userId: string, provider: string, subject: string): Promise<boolean> {
    const r = await this.#db.asService((tx) =>
      tx.query(`update public.users set external_provider = $2, external_subject = $3 where id = $1 and external_provider is null`, [
        userId,
        provider,
        subject,
      ]),
    );
    return r.rowCount === 1;
  }

  listSessions(userId: string): Promise<StoredSession[]> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query<{
        token_hash: string;
        user_id: string;
        created_at: Date;
        expires_at: Date;
        user_agent: string | null;
        last_seen_at: Date | null;
      }>(
        `select token_hash, user_id, created_at, expires_at, user_agent, last_seen_at from public.auth_sessions where user_id = $1 order by created_at desc limit 100`,
        [userId],
      );
      return r.rows.map((x) => ({
        tokenHash: x.token_hash,
        userId: x.user_id,
        createdAt: x.created_at,
        expiresAt: x.expires_at,
        userAgent: x.user_agent,
        lastSeenAt: x.last_seen_at,
      }));
    });
  }

  async deleteSessionsForUserExcept(userId: string, keepTokenHash: string): Promise<void> {
    await this.#db.asService((tx) => tx.query(`delete from public.auth_sessions where user_id = $1 and token_hash <> $2`, [userId, keepTokenHash]));
  }

  findSession(tokenHash: string): Promise<{ userId: string; expiresAt: Date } | null> {
    return this.#db.asService(async (tx) => {
      // Records activity at most every 5 minutes, so the sessions list can show when a device was last used
      // without a write on every request.
      const r = await tx.query<{ user_id: string; expires_at: Date }>(
        `with seen as (
           update public.auth_sessions set last_seen_at = now()
            where token_hash = $1 and (last_seen_at is null or last_seen_at < now() - interval '5 minutes')
         )
         select user_id, expires_at from public.auth_sessions where token_hash = $1`,
        [tokenHash],
      );
      return r.rows[0] ? { userId: r.rows[0].user_id, expiresAt: r.rows[0].expires_at } : null;
    });
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.#db.asService((tx) => tx.query(`delete from public.auth_sessions where token_hash = $1`, [tokenHash]));
  }

  async deleteSessionsForUser(userId: string): Promise<void> {
    await this.#db.asService((tx) => tx.query(`delete from public.auth_sessions where user_id = $1`, [userId]));
  }

  async createToken(t: { tokenHash: string; userId: string; purpose: TokenPurpose; expiresAt: Date }): Promise<void> {
    await this.#db.asService((tx) =>
      tx.query(`insert into public.auth_tokens (token_hash, user_id, purpose, expires_at) values ($1, $2, $3, $4)`, [
        t.tokenHash,
        t.userId,
        t.purpose,
        t.expiresAt,
      ]),
    );
  }

  /** Single statement: two concurrent consumers cannot both receive the same token. */
  consumeToken(tokenHash: string, purpose: TokenPurpose, now: Date): Promise<string | null> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query<{ user_id: string }>(
        `delete from public.auth_tokens where token_hash = $1 and purpose = $2 and expires_at > $3 returning user_id`,
        [tokenHash, purpose, now],
      );
      return r.rows[0]?.user_id ?? null;
    });
  }
}
