import "server-only";
import { container } from "./container";

/**
 * CSRF defense for cookie-authenticated JSON endpoints: state-changing requests must come from this app's
 * own origin. (SameSite=Lax cookies are the first line; this check covers the rest.) Returns a Response to
 * send when the request must be refused, or null when it may proceed.
 */
export function rejectCrossOrigin(request: Request): Response | null {
  const expected = new URL(container().config.NEXUS_APP_URL).origin;
  const origin = request.headers.get("origin");
  if (origin === expected) return null;
  return Response.json({ error: "cross-origin request refused" }, { status: 403 });
}

/**
 * Fixed-window counter in the cache port. In-memory by default, so limits apply per process; use a shared
 * cache adapter (Redis) when running several web instances.
 */
export async function allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const cache = container().cache;
  const k = `rl:${key}`;
  const now = Date.now();
  const cur = await cache.get<{ n: number; resetAt: number }>(k);
  if (cur && cur.resetAt > now) {
    if (cur.n >= limit) return false;
    await cache.set(k, { n: cur.n + 1, resetAt: cur.resetAt }, { ttlSeconds: Math.ceil((cur.resetAt - now) / 1000) });
    return true;
  }
  await cache.set(k, { n: 1, resetAt: now + windowSeconds * 1000 }, { ttlSeconds: windowSeconds });
  return true;
}
