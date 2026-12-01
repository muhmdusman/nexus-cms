import { getPublicMedia, getPublicSite, listSitemapEntries } from "@nexus-cms/content";
import { buildSitemapIndexXml, buildSitemapXml, splitSitemap, type SitemapEntry } from "@nexus-cms/seo";
import { container } from "@/server/container";
import { largestImage } from "@/lib/render";
import { appOrigin, isUuidString, siteBasePath } from "@/lib/public-site";

export const dynamic = "force-dynamic";

const HEADERS = { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" };
const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * XML sitemap of a site: the home page plus every published, indexable entry of the types chosen in the sitemap
 * settings, with lastmod and the featured image (image sitemap extension). Above 50,000 URLs `/sitemap.xml` becomes a
 * sitemap index pointing at `/sitemap.xml?page=n`. Files are split by URL count; one image per URL keeps every file
 * far below the 50 MB limit. Sites hidden from search engines (noindexSite) have no sitemap.
 */
export async function GET(request: Request, ctx: { params: Promise<{ org: string; site: string }> }): Promise<Response> {
  const { org, site } = await ctx.params;
  const c = container();
  const info = await getPublicSite(c.db, { orgSlug: org, siteSlug: site });
  if (!info || info.settings.seo.noindexSite) return notFound();

  const pageParam = new URL(request.url).searchParams.get("page");
  if (pageParam !== null && !/^[1-9]\d{0,3}$/.test(pageParam)) return notFound();

  const siteUrl = `${appOrigin(c.config.NEXUS_APP_URL)}${siteBasePath(org, site)}`;
  const rows = await listSitemapEntries(c.db, { orgSlug: org, siteSlug: site });
  const all: Array<SitemapEntry & { mediaId: string | null }> = [
    { loc: siteUrl, ...(rows[0] ? { lastmod: rows[0].updatedAt } : {}), mediaId: null },
    ...rows.map((r) => ({ loc: `${siteUrl}${r.path}`, lastmod: r.updatedAt, mediaId: r.featuredMediaId })),
  ];
  const chunks = splitSitemap(all);

  if (pageParam === null && chunks.length > 1) {
    const xml = buildSitemapIndexXml(
      chunks.map((chunk, i) => ({ loc: `${siteUrl}/sitemap.xml?page=${i + 1}`, ...(chunk[0]?.lastmod ? { lastmod: newest(chunk) } : {}) })),
    );
    return new Response(xml, { headers: HEADERS });
  }
  const chunk = chunks[pageParam === null ? 0 : Number(pageParam) - 1] ?? (pageParam === null ? [] : null);
  if (!chunk) return notFound();

  const media = await getPublicMedia(c.db, [...new Set(chunk.map((e) => e.mediaId).filter(isUuidString))], info.siteId);
  const entries: SitemapEntry[] = chunk.map(({ mediaId, ...e }) => {
    const v = mediaId ? largestImage(media, mediaId) : null;
    return v ? { ...e, images: [c.delivery.publicUrl(v.storageKey)] } : e;
  });
  return new Response(buildSitemapXml(entries), { headers: HEADERS });
}

function newest(entries: SitemapEntry[]): string {
  return entries.reduce((max, e) => (e.lastmod && e.lastmod > max ? e.lastmod : max), "");
}
