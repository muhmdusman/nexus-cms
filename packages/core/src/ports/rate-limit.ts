/**
 * Fixed-window rate limiter port. `hit` counts one attempt for `key` and returns false once more than `limit`
 * attempts happened in the current window. Implementations: memory (single process), Postgres (shared by all
 * instances; default), Redis (optional).
 */
export interface RateLimiter {
  hit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}
