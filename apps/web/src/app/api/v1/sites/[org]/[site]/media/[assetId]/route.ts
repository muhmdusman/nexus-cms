import { ApiProblem, json, preflight, requireUuid } from "@/server/api";
import { publicEndpoint } from "@/app/api/v1/_lib/server";
import { publicMediaMap, requirePublicSite, serializeMedia } from "@/app/api/v1/_lib/public";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ org: string; site: string; assetId: string }> };

/** A public media asset of the site with URLs of its processed variants. Private, unprocessed or rejected media answer 404. */
export function GET(request: Request, ctx: Ctx): Promise<Response> {
  return publicEndpoint(request, async () => {
    const { org, site, assetId } = await ctx.params;
    const id = requireUuid(assetId, "media");
    const s = await requirePublicSite(org, site);
    const m = (await publicMediaMap(s.siteId, [id])).get(id);
    const media = m ? serializeMedia(id, m) : null;
    if (!media || media.variants.length === 0) throw new ApiProblem("not_found", "Media not found");
    return json("public", { media });
  });
}

export const OPTIONS = (): Response => preflight();
