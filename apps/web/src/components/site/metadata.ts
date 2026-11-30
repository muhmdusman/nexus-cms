import "server-only";
import type { Metadata } from "next";
import type { PublishedEntry } from "@nexus-cms/content";
import { buildPageMetadata } from "@nexus-cms/seo";
import { applyTitleTemplate, withPage } from "@/lib/public-site";
import { shareImageUrl, type SiteContext } from "./data";

/** `<link rel="alternate" type="application/rss+xml">` for the site feed. Pages repeat it because Next replaces `alternates` as a whole. */
export const feedAlternate = (ctx: SiteContext) => ({ "application/rss+xml": [{ url: `${ctx.siteUrl}/feed.xml`, title: `${ctx.site.name} (RSS)` }] });

const pageSuffix = (page: number) => (page > 1 ? ` (page ${page})` : "");

/**
 * Metadata of an entry page. Title: an explicit SEO title is used as written; otherwise the entry title goes through
 * the site's title template. Robots: noindex when the entry says so or the whole site is hidden from search engines.
 */
export async function entryMetadata(ctx: SiteContext, entry: PublishedEntry, opts: { isHome: boolean; page: number }): Promise<Metadata> {
  const s = ctx.site.settings;
  const path = opts.isHome ? ctx.siteUrl : `${ctx.siteUrl}${entry.path}`;
  const pageUrl = withPage(path, opts.page);
  const image = await shareImageUrl(ctx, [entry.seo.og_image_media_id, entry.featuredMediaId]);
  const explicit = entry.seo.seo_title?.trim();
  const title = explicit ? `${explicit}${pageSuffix(opts.page)}` : applyTitleTemplate(s.seo.titleTemplate, `${entry.title}${pageSuffix(opts.page)}`);
  const m = buildPageMetadata({
    title,
    metaDescription:
      entry.seo.meta_description ||
      entry.summary ||
      (typeof entry.fields.description === "string" ? entry.fields.description : null) ||
      s.seo.defaultDescription ||
      s.description,
    // A canonical override only applies to the first page of a listing; later pages are their own canonical.
    canonicalUrl: opts.page > 1 ? null : entry.seo.canonical_url,
    pageUrl,
    siteName: ctx.site.name,
    robotsIndex: s.seo.noindexSite ? false : entry.seo.robots_index !== false,
    robotsFollow: s.seo.noindexSite ? false : entry.seo.robots_follow !== false,
    imageUrl: image?.url ?? null,
    imageAlt: image?.alt ?? null,
    type: entry.typeKey === "post" ? "article" : "website",
    ...(entry.typeKey === "post" ? { publishedTime: entry.publishedAt, modifiedTime: entry.updatedAt } : {}),
  });
  return toNext(ctx, m);
}

/** Metadata of the home page when it lists the latest posts. */
export async function homeListMetadata(ctx: SiteContext, page: number): Promise<Metadata> {
  const s = ctx.site.settings;
  const image = await shareImageUrl(ctx, []);
  const m = buildPageMetadata({
    title: page > 1 ? applyTitleTemplate(s.seo.titleTemplate, `Latest posts${pageSuffix(page)}`) : ctx.site.name,
    metaDescription: s.description || s.seo.defaultDescription,
    pageUrl: withPage(ctx.siteUrl, page),
    siteName: ctx.site.name,
    robotsIndex: !s.seo.noindexSite,
    robotsFollow: !s.seo.noindexSite,
    imageUrl: image?.url ?? null,
    imageAlt: image?.alt ?? null,
    type: "website",
  });
  return toNext(ctx, m);
}

function toNext(ctx: SiteContext, m: ReturnType<typeof buildPageMetadata>): Metadata {
  return {
    title: { absolute: m.title },
    ...(m.description ? { description: m.description } : {}),
    alternates: { canonical: m.canonical, types: feedAlternate(ctx) },
    robots: m.robots,
    openGraph: m.openGraph as Metadata["openGraph"],
    twitter: m.twitter as Metadata["twitter"],
  };
}
