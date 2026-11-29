import type { Cache, CacheSetOptions } from "../ports/cache.ts";

interface Entry {
  value: unknown;
  expiresAt: number | undefined;
  tags: string[];
}

/** Single-process cache with TTL and tag invalidation. */
export class MemoryCache implements Cache {
  readonly #entries = new Map<string, Entry>();
  readonly #now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? Date.now;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== undefined && entry.expiresAt <= this.#now()) {
      this.#entries.delete(key);
      return undefined;
    }
    return structuredClone(entry.value) as T;
  }

  async set<T>(key: string, value: T, options: CacheSetOptions = {}): Promise<void> {
    this.#entries.set(key, {
      value: structuredClone(value),
      expiresAt: options.ttlSeconds !== undefined ? this.#now() + options.ttlSeconds * 1000 : undefined,
      tags: options.tags ?? [],
    });
  }

  async delete(key: string): Promise<void> {
    this.#entries.delete(key);
  }

  async invalidateTag(tag: string): Promise<void> {
    for (const [key, entry] of this.#entries) if (entry.tags.includes(tag)) this.#entries.delete(key);
  }
}
