/**
 * Asset delivery (CDN) port. Only processed objects are deliverable.
 * Implementations: local (served by the app), CloudFront, Cloudflare, any reverse proxy base URL.
 */
export interface AssetDelivery {
  /** URL for a processed, public asset. Throws for keys that are not deliverable (e.g. quarantine). */
  publicUrl(key: string): string;
  /** Time-limited URL for private processed assets. */
  signedUrl(key: string, ttlSeconds: number): Promise<string>;
  /** Invalidate cached copies after replacement or deletion. May be a no-op. */
  purge(keys: string[]): Promise<void>;
}
