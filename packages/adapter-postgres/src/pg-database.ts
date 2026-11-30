import pg from "pg";
import type { Database, QueryResult, Transaction } from "@nexus-cms/core";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PgDatabaseOptions {
  connectionString?: string;
  /** Provide an existing pool (tests, shared pools). It is not closed by `close()`. */
  pool?: pg.Pool;
  max?: number;
}

/**
 * PostgreSQL Database port. Every unit of work is one transaction that first selects the database
 * role and, for users, the caller identity read by `private.current_user_id()`, so Row Level Security
 * applies exactly as it does in production. `SET LOCAL` guarantees nothing leaks to the next checkout.
 *
 * The connecting role must be allowed to `SET ROLE` to anon, authenticated and service_role.
 * Production should connect as a non-superuser that is a member of those three roles.
 */
export class PgDatabase implements Database {
  readonly #pool: pg.Pool;
  readonly #ownsPool: boolean;

  constructor(options: PgDatabaseOptions) {
    if (options.pool) {
      this.#pool = options.pool;
      this.#ownsPool = false;
    } else {
      if (!options.connectionString) throw new Error("PgDatabase needs a connectionString or a pool");
      this.#pool = new pg.Pool({ connectionString: options.connectionString, max: options.max ?? 10 });
      this.#ownsPool = true;
    }
  }

  asUser<T>(userId: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    if (!UUID_RE.test(userId)) return Promise.reject(new Error("asUser requires a UUID user id"));
    return this.#run(
      async (c) => {
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
        await c.query("set local role authenticated");
      },
      fn,
    );
  }

  asAnonymous<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.#run(async (c) => void (await c.query("set local role anon")), fn);
  }

  asService<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.#run(async (c) => void (await c.query("set local role service_role")), fn);
  }

  async close(): Promise<void> {
    if (this.#ownsPool) await this.#pool.end();
  }

  async #run<T>(setup: (client: pg.PoolClient) => Promise<void>, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    const client = await this.#pool.connect();
    let broken: Error | undefined;
    try {
      await client.query("begin");
      await setup(client);
      const tx: Transaction = {
        async query<R = Record<string, unknown>>(sql: string, params: readonly unknown[] = []): Promise<QueryResult<R>> {
          const result = await client.query(sql, [...params]);
          return { rows: result.rows as R[], rowCount: result.rowCount ?? 0 };
        },
      };
      const out = await fn(tx);
      await client.query("commit");
      return out;
    } catch (e) {
      try {
        await client.query("rollback");
      } catch (rollbackError) {
        // The connection is unusable: release(err) discards it instead of returning it to the pool.
        broken = rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
      }
      throw e;
    } finally {
      client.release(broken);
    }
  }
}
