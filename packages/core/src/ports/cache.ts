export interface CacheSetOptions {
  ttlSeconds?: number;
  /** Tags allow group invalidation, e.g. every page of a site. */
  tags?: string[];
}

/**
 * Cache port for server-side data. Never used for authorization decisions.
 * Implementations: in-memory (single process), Redis/Valkey, Cloudflare KV (optional).
 */
export interface Cache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, options?: CacheSetOptions): Promise<void>;
  delete(key: string): Promise<void>;
  invalidateTag(tag: string): Promise<void>;
}
