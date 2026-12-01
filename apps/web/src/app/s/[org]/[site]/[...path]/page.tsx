import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { LISTING_RELATION, loadHomeEntry, loadSite, loadSiteLogo, resolvePath } from "@/components/site/data";
import { EntryView } from "@/components/site/entry-view";
import { entryMetadata } from "@/components/site/metadata";
import { parsePageParam } from "@/lib/public-site";

export const dynamic = "force-dynamic";

type Params = { org: string; site: string; path: string[] };
type Search = Record<string, string | string[] | undefined>;

/** Metadata and page share the cached site and path lookups (React `cache`, one query each per request). */
async function load(params: Promise<Params>) {
  const p = await params;
  const [ctx, r] = await Promise.all([loadSite(p.org, p.site), resolvePath(p.org, p.site, p.path.join("/"))]);
  return ctx && r?.kind === "entry" ? { ctx, entry: r.entry } : null;
}

export async function generateMetadata({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }): Promise<Metadata> {
  const data = await load(params);
  // Redirects and 404s are answered by the layout; this only avoids failing while they are.
  if (!data) return { title: "Not found", robots: { index: false, follow: false } };
  const page = LISTING_RELATION[data.entry.typeKey] ? (parsePageParam((await searchParams).page) ?? 1) : 1;
  const home = await loadHomeEntry(data.ctx.org, data.ctx.siteSlug);
  const meta = await entryMetadata(data.ctx, data.entry, { isHome: false, page });
  // The entry chosen as home page is also reachable at its own path; point search engines at the site root.
  if (home?.entryId === data.entry.entryId && !data.entry.seo.canonical_url)
    return { ...meta, alternates: { ...meta.alternates, canonical: data.ctx.siteUrl } };
  return meta;
}

export default async function PublicEntryPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  const data = await load(params);
  if (!data) notFound();
  const page = parsePageParam((await searchParams).page);
  // Only category, tag and author pages are paginated; ?page= on other entries would be duplicate content.
  if (page === null || (page > 1 && !LISTING_RELATION[data.entry.typeKey])) notFound();
  const [nonce, logo] = await Promise.all([headers().then((h) => h.get("x-nonce") ?? undefined), loadSiteLogo(data.ctx.org, data.ctx.siteSlug)]);
  return <EntryView ctx={data.ctx} entry={data.entry} page={page} isHome={false} nonce={nonce} logoUrl={logo?.absoluteUrl ?? null} />;
}
