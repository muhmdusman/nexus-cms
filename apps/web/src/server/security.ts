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

/** Fixed-window rate limit through the RateLimiter port (Postgres by default: shared by every instance). */
export function allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  return container().rateLimiter.hit(key, limit, windowSeconds);
}
