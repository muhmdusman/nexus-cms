import { json, preflight } from "@/server/api";
import { publicEndpoint } from "@/app/api/v1/_lib/server";
import { loadPublicEntry } from "@/app/api/v1/_lib/public";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ org: string; site: string; path: string[] }> };

/**
 * A published entry by its public path (`/slug` or `/prefix/slug`), with its document, rendered HTML (skip with
 * `?html=0`), published related entries and public media. When the path is a redirect the answer is
 * `200 { redirect: { destination, status } }` and the client decides whether to follow it.
 */
export function GET(request: Request, ctx: Ctx): Promise<Response> {
  return publicEndpoint(request, async () => {
    const { org, site, path } = await ctx.params;
    const html = new URL(request.url).searchParams.get("html") !== "0";
    return json("public", await loadPublicEntry(org, site, path, { html }));
  });
}

export const OPTIONS = (): Response => preflight();
