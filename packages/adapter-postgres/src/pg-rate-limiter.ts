import type { Database, RateLimiter } from "@nexus-cms/core";

/** Shared fixed-window rate limiter in public.rate_limits. Works across any number of app instances. */
export class PostgresRateLimiter implements RateLimiter {
  readonly #db: Database;

  constructor(options: { db: Database }) {
    this.#db = options.db;
  }

  async hit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const r = await this.#db.asService((tx) =>
      tx.query<{ allowed: boolean }>(`select public.rate_limit_hit($1, $2, $3) as allowed`, [key.slice(0, 300), limit, windowSeconds]),
    );
    return r.rows[0]?.allowed === true;
  }

  /** Removes expired buckets. Called periodically by the worker. */
  async sweep(): Promise<number> {
    const r = await this.#db.asService((tx) => tx.query(`delete from public.rate_limits where reset_at < now() - interval '1 hour'`));
    return r.rowCount;
  }
}
