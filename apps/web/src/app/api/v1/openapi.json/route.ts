import { openApiDocument } from "@/server/openapi";

export const dynamic = "force-static";

/** The OpenAPI 3.1 description of `/api/v1`. Readable from any origin (tooling, API explorers). */
export function GET(): Response {
  return Response.json(openApiDocument, {
    headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" },
  });
}
