import { json, preflight } from "@/server/api";
import { publicEndpoint } from "@/app/api/v1/_lib/server";
import { publicMediaMap, requirePublicSite, serializeSite } from "@/app/api/v1/_lib/public";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ org: string; site: string }> };

/** Public site information: name, description, navigation, footer, theme key and public SEO defaults. */
export function GET(request: Request, ctx: Ctx): Promise<Response> {
  return publicEndpoint(request, async () => {
    const { org, site } = await ctx.params;
    const s = await requirePublicSite(org, site);
    const media = await publicMediaMap(
      s.siteId,
      [s.settings.logoMediaId, s.settings.seo.defaultOgImageId].filter((x): x is string => !!x),
    );
    return json("public", { site: serializeSite(org, site, s, media) });
  });
}

export const OPTIONS = (): Response => preflight();
