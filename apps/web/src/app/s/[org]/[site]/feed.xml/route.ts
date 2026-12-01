import { getPublicSite, listPublished } from "@nexus-cms/content";
import { container } from "@/server/container";
import { appOrigin, buildRssXml, siteBasePath } from "@/lib/public-site";

export const dynamic = "force-dynamic";

const FEED_SIZE = 20;

/** RSS 2.0 feed of the latest published posts. Every value is XML-escaped by buildRssXml. */
export async function GET(_request: Request, ctx: { params: Promise<{ org: string; site: string }> }): Promise<Response> {
  const { org, site } = await ctx.params;
  const c = container();
  const info = await getPublicSite(c.db, { orgSlug: org, siteSlug: site });
  if (!info) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const siteUrl = `${appOrigin(c.config.NEXUS_APP_URL)}${siteBasePath(org, site)}`;
  const { items } = await listPublished(c.db, { orgSlug: org, siteSlug: site, type: "post", limit: FEED_SIZE });
  const xml = buildRssXml({
    title: info.name,
    siteUrl,
    feedUrl: `${siteUrl}/feed.xml`,
    description: info.settings.description || info.settings.seo.defaultDescription,
    language: info.defaultLocale,
    items: items.map((i) => ({ title: i.title, url: `${siteUrl}${i.path}`, description: i.summary || i.description, publishedAt: i.publishedAt })),
  });
  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      ...(info.settings.seo.noindexSite ? { "X-Robots-Tag": "noindex" } : {}),
    },
  });
}
