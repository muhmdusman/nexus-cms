import type { RateLimiter } from "../ports/rate-limit.ts";

/** Single-process limiter for tests and single-instance deployments. */
export class MemoryRateLimiter implements RateLimiter {
  readonly #buckets = new Map<string, { count: number; resetAt: number }>();
  readonly #now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? Date.now;
  }

  async hit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const now = this.#now();
    const b = this.#buckets.get(key);
    if (!b || b.resetAt <= now) {
      this.#buckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
      if (this.#buckets.size > 50_000) for (const [k, v] of this.#buckets) if (v.resetAt <= now) this.#buckets.delete(k);
      return 1 <= limit;
    }
    b.count += 1;
    return b.count <= limit;
  }
}
