import "server-only";
import { authenticateApiKey, emitEvent, hasScope, type ApiPrincipal, type ApiScope, type WebhookEvent } from "@nexus-cms/content";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { authorizeManagement, handle, limitPublic, type ApiDeps } from "@/server/api";

/** Real dependencies of the API helpers. */
export const apiDeps = (): ApiDeps => ({
  authenticate: (token) => authenticateApiKey(container().db, token),
  hasScope,
  allow,
});

/** Management endpoint: Bearer API key with `scope`, rate limited per key, `no-store`, no CORS. */
export function management(request: Request, scope: ApiScope, fn: (principal: ApiPrincipal) => Promise<Response>): Promise<Response> {
  return handle("management", async () => fn(await authorizeManagement(request.headers, scope, apiDeps())));
}

/** Public delivery endpoint: anonymous, rate limited per client IP, CORS `*`, short shared cache. */
export function publicEndpoint(request: Request, fn: () => Promise<Response>): Promise<Response> {
  return handle("public", async () => {
    await limitPublic(request.headers, allow);
    return fn();
  });
}

/**
 * Queues webhook deliveries for an event. The content services do not emit events themselves (the worker emits
 * them for scheduled publishing), so API actions do it after the change committed. A failure to queue is logged
 * and does not undo the change.
 */
export async function emitSafely(siteId: string, event: WebhookEvent, data: Record<string, unknown>): Promise<void> {
  const c = container();
  try {
    await emitEvent({ db: c.db, queue: c.queue }, { siteId, event, data: { ...data, source: "api" } });
  } catch (e) {
    console.error("[api] webhook emit failed", event, e);
  }
}
