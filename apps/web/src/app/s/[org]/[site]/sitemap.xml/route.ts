import { listPublishedArticles } from "@nexus-cms/content";
import { buildSitemapXml } from "@nexus-cms/seo";
import { container } from "@/server/container";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: { params: Promise<{ org: string; site: string }> }): Promise<Response> {
  const { org, site } = await ctx.params;
  const c = container();
  const data = await listPublishedArticles(c.db, { orgSlug: org, siteSlug: site, limit: 100 });
  if (!data) return new Response("Not found", { status: 404 });
  const base = `${c.config.NEXUS_APP_URL.replace(/\/$/, "")}/s/${org}/${site}`;
  const xml = buildSitemapXml([{ loc: base }, ...data.items.map((i) => ({ loc: `${base}/${i.slug}`, lastmod: i.publishedAt }))]);
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
