import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { LISTING_RELATION, listPosts, loadHomeEntry, loadListMedia, loadSite, loadSiteLogo } from "@/components/site/data";
import { EntryView } from "@/components/site/entry-view";
import { JsonLdScript, siteLd } from "@/components/site/jsonld";
import { entryMetadata, homeListMetadata } from "@/components/site/metadata";
import { PostListing } from "@/components/site/post-list";
import { parsePageParam } from "@/lib/public-site";

export const dynamic = "force-dynamic";

type Params = { org: string; site: string };
type Search = Record<string, string | string[] | undefined>;

/**
 * Site home. When `settings.homePageId` points at a published entry, that entry is rendered here (its canonical URL is
 * the site root). Otherwise the latest published posts are listed, `settings.postsPerPage` per page (`?page=n`).
 */
export async function generateMetadata({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }): Promise<Metadata> {
  const p = await params;
  const ctx = await loadSite(p.org, p.site);
  if (!ctx) return { title: "Not found", robots: { index: false, follow: false } };
  const home = await loadHomeEntry(p.org, p.site);
  const page = parsePageParam((await searchParams).page) ?? 1;
  if (home) return entryMetadata(ctx, home, { isHome: true, page: LISTING_RELATION[home.typeKey] ? page : 1 });
  return homeListMetadata(ctx, page);
}

export default async function SiteHomePage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  const p = await params;
  const ctx = await loadSite(p.org, p.site);
  if (!ctx) notFound();
  const page = parsePageParam((await searchParams).page);
  if (page === null) notFound();
  const [home, logo, nonce] = await Promise.all([
    loadHomeEntry(p.org, p.site),
    loadSiteLogo(p.org, p.site),
    headers().then((h) => h.get("x-nonce") ?? undefined),
  ]);
  const logoUrl = logo?.absoluteUrl ?? null;

  if (home) {
    if (page > 1 && !LISTING_RELATION[home.typeKey]) notFound();
    return <EntryView ctx={ctx} entry={home} page={page} isHome nonce={nonce} logoUrl={logoUrl} />;
  }

  const { items, total } = await listPosts(ctx, page);
  if (page > 1 && items.length === 0) notFound();
  const media = await loadListMedia(ctx, items);
  const description = ctx.site.settings.description;

  return (
    <div className="nx-container py-10 sm:py-14">
      <div className="mx-auto max-w-3xl">
        <header className="mb-10">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl" data-testid="site-title">
            {ctx.site.name}
          </h1>
          {description ? <p className="mt-4 text-lg text-[var(--site-muted-fg)]">{description}</p> : null}
        </header>
        <section aria-labelledby="latest-heading">
          <h2 id="latest-heading" className="mb-8 text-2xl font-semibold tracking-tight">
            {page > 1 ? `Latest posts, page ${page}` : "Latest posts"}
          </h2>
          <PostListing
            items={items}
            total={total}
            page={page}
            perPage={ctx.site.settings.postsPerPage}
            media={media}
            base={ctx.base}
            path={ctx.base}
            emptyTitle="Nothing published yet"
            emptyDescription="Posts appear here as soon as they are published."
            headingLevel={3}
          />
        </section>
      </div>
      <JsonLdScript data={siteLd(ctx, logoUrl)} nonce={nonce} />
    </div>
  );
}
