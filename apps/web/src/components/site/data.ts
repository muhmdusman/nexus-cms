import "server-only";
import { cache } from "react";
import { validateBlockData } from "@nexus-cms/blocks";
import {
  getPublicBlocks,
  getPublicMedia,
  getPublicSite,
  getPublishedSummaries,
  listPublished,
  resolvePublicPath,
  type PublicSite,
  type PublishedEntry,
  type PublishedListEntry,
} from "@nexus-cms/content";
import type { Document } from "@nexus-cms/editor";
import type { BlockEntrySummary } from "@nexus-cms/blocks";
import { container } from "@/server/container";
import { buildRenderOptions, collectMediaIds, collectReusableIds, largestImage, resolveImageFrom, type MediaMap, type VariantRef } from "@/lib/render";
import { appOrigin, classifyFieldValue, siteHref, isUuidString, RESERVED_FIELD_KEYS, siteBasePath, type FieldValue } from "@/lib/public-site";

/**
 * Data access for the public website. Every read runs as the anonymous database role through the published-snapshot
 * functions of @nexus-cms/content, so drafts and private media can never appear. Lookups that both generateMetadata
 * and the page need are wrapped in React `cache` (one query per request).
 */

export type Summary = { typeKey: string; title: string; path: string; fields: Record<string, unknown> };

export interface SiteContext {
  org: string;
  siteSlug: string;
  site: PublicSite;
  /** "/s/{org}/{site}" */
  base: string;
  /** Absolute URL of the site home, e.g. "https://cms.example/s/acme/blog". */
  siteUrl: string;
  origin: string;
}

export const urlFor = (v: VariantRef): string => container().delivery.publicUrl(v.storageKey);

export const loadSite = cache(async (org: string, siteSlug: string): Promise<SiteContext | null> => {
  const c = container();
  const site = await getPublicSite(c.db, { orgSlug: org, siteSlug });
  if (!site) return null;
  const origin = appOrigin(c.config.NEXUS_APP_URL);
  const base = siteBasePath(org, siteSlug);
  return { org, siteSlug, site, base, siteUrl: `${origin}${base}`, origin };
});

/** `path` is the joined segments ("a/b"); a string keeps the cache key stable. */
export const resolvePath = cache(async (org: string, siteSlug: string, path: string) =>
  resolvePublicPath(container().db, { orgSlug: org, siteSlug, segments: path.split("/").filter(Boolean), validateBlock: validateBlockData }),
);

/** The published entry chosen as the site's home page, or null (then the home lists the latest posts). */
export const loadHomeEntry = cache(async (org: string, siteSlug: string): Promise<PublishedEntry | null> => {
  const ctx = await loadSite(org, siteSlug);
  const id = ctx?.site.settings.homePageId;
  if (!ctx || !id) return null;
  const summary = (await getPublishedSummaries(container().db, { orgSlug: org, siteSlug, ids: [id] })).get(id);
  if (!summary) return null;
  const r = await resolvePath(org, siteSlug, summary.path.replace(/^\/+/, ""));
  return r?.kind === "entry" && r.entry.entryId === id ? r.entry : null;
});

/** Media keyed by a sorted id list so metadata and page share the query. */
const loadMediaKeyed = cache(async (siteId: string, key: string): Promise<MediaMap> =>
  key ? getPublicMedia(container().db, key.split(","), siteId) : new Map(),
);
export const loadMedia = (siteId: string, ids: Array<string | null | undefined>): Promise<MediaMap> =>
  loadMediaKeyed(siteId, [...new Set(ids.filter(isUuidString).map((i) => i.toLowerCase()))].sort().join(","));

export const loadSiteLogo = cache(async (org: string, siteSlug: string) => {
  const ctx = await loadSite(org, siteSlug);
  const id = ctx?.site.settings.logoMediaId;
  if (!ctx || !id) return null;
  const media = await loadMedia(ctx.site.siteId, [id]);
  const img = resolveImageFrom(media, urlFor, id);
  const largest = largestImage(media, id);
  return img ? { image: img, alt: media.get(id)?.alt ?? "", absoluteUrl: largest ? urlFor(largest) : img.src } : null;
});

/** Absolute URL of the share image of an entry: SEO image, featured image, then the site default. */
export async function shareImageUrl(ctx: SiteContext, ids: Array<string | null | undefined>): Promise<{ url: string; alt: string } | null> {
  const candidates = [...ids, ctx.site.settings.seo.defaultOgImageId].filter(isUuidString);
  if (!candidates.length) return null;
  const media = await loadMedia(ctx.site.siteId, candidates);
  for (const id of candidates) {
    const v = largestImage(media, id.toLowerCase()) ?? largestImage(media, id);
    if (v) return { url: urlFor(v), alt: media.get(v.assetId)?.alt ?? "" };
  }
  return null;
}

/** Relation keys of the built-in post type (database/migrations/20261129000006_cms_model.sql builtin_type_fields). */
export const POST_RELATIONS = { categories: "categories", tags: "tags", authors: "authors" } as const;
/** Which relation of posts points at an entry of this type. */
export const LISTING_RELATION: Record<string, string> = { category: POST_RELATIONS.categories, tag: POST_RELATIONS.tags, author: POST_RELATIONS.authors };

export interface PostListing {
  items: PublishedListEntry[];
  total: number;
}

export async function listPosts(ctx: SiteContext, page: number, filter?: { relation: string; target: string }): Promise<PostListing> {
  const perPage = ctx.site.settings.postsPerPage;
  return listPublished(container().db, {
    orgSlug: ctx.org,
    siteSlug: ctx.siteSlug,
    type: "post",
    ...(filter ? { relation: filter.relation, target: filter.target } : {}),
    limit: perPage,
    offset: (page - 1) * perPage,
  });
}

function containsBlockType(doc: Document | null, reusable: Map<string, { blockType: string }>, type: string): boolean {
  if (!doc) return false;
  let found = false;
  const visit = (n: Document["content"][number]): void => {
    if (found) return;
    if (n.type === "block" && n.attrs?.blockType === type) found = true;
    else if (n.type === "reusableBlock" && typeof n.attrs?.blockId === "string" && reusable.get(n.attrs.blockId)?.blockType === type) found = true;
    n.content?.forEach(visit);
  };
  doc.content.forEach(visit);
  return found;
}

export interface CustomField {
  key: string;
  value: FieldValue;
}

export interface EntryPageData {
  media: MediaMap;
  reusable: Map<string, { blockType: string; data: Record<string, unknown> }>;
  summaries: Map<string, Summary>;
  /** Posts listed on a category, tag or author page. */
  listing: PostListing | null;
  customFields: CustomField[];
  renderOptions: ReturnType<typeof buildRenderOptions>;
}

/**
 * Everything an entry page renders besides the entry itself: reusable blocks, related entries (post taxonomy, custom
 * field references), the post listing of taxonomy and author pages, recent posts for "Recent articles" blocks, and
 * every media asset in one query.
 */
export async function loadEntryPageData(ctx: SiteContext, entry: PublishedEntry, page: number): Promise<EntryPageData> {
  const db = container().db;
  const doc = entry.document;
  const reusable = await getPublicBlocks(db, { orgSlug: ctx.org, siteSlug: ctx.siteSlug, ids: collectReusableIds(doc) });

  const isBuiltin = ["post", "page", "landing_page", "category", "tag", "author"].includes(entry.typeKey);
  const customFields: CustomField[] = [];
  if (!isBuiltin) {
    for (const [key, raw] of Object.entries(entry.fields)) {
      if (RESERVED_FIELD_KEYS.has(key)) continue;
      const value = classifyFieldValue(raw);
      if (value) customFields.push({ key, value });
    }
  }
  const refIds = customFields.flatMap((f) =>
    f.value.kind === "ref" ? [f.value.id] : f.value.kind === "list" ? f.value.items.flatMap((i) => (i.kind === "ref" ? [i.id] : [])) : [],
  );
  const relationIds = entry.typeKey === "post" ? Object.values(POST_RELATIONS).flatMap((k) => (entry.relations[k] ?? []).filter(isUuidString)) : [];
  const relation = LISTING_RELATION[entry.typeKey];

  const [summaries, listing, recent] = await Promise.all([
    getPublishedSummaries(db, { orgSlug: ctx.org, siteSlug: ctx.siteSlug, ids: [...new Set([...relationIds, ...refIds])] }),
    relation ? listPosts(ctx, page, { relation, target: entry.entryId }) : Promise.resolve(null),
    containsBlockType(doc, reusable, "article_list")
      ? listPublished(db, { orgSlug: ctx.org, siteSlug: ctx.siteSlug, type: "post", limit: 12 })
      : Promise.resolve(null),
  ]);

  const avatar = entry.typeKey === "author" && isUuidString(entry.fields.avatar) ? entry.fields.avatar : null;
  const extra = [
    entry.featuredMediaId,
    avatar,
    ...refIds,
    ...(listing?.items ?? []).map((i) => i.featuredMediaId),
    ...(recent?.items ?? []).map((i) => i.featuredMediaId),
  ];
  const media = await getPublicMedia(db, collectMediaIds(doc, extra, reusable), ctx.site.siteId);

  const recentEntries: BlockEntrySummary[] = (recent?.items ?? []).filter((i) => i.entryId !== entry.entryId).map((i) => toBlockEntry(ctx, media, i));
  const renderOptions = buildRenderOptions({
    media,
    urlFor,
    reusableBlocks: reusable,
    recentEntries,
    siteName: ctx.site.name,
    resolveHref: (h) => siteHref(ctx.base, h) ?? h,
  });
  return { media, reusable, summaries, listing, customFields, renderOptions };
}

/** Media needed by a plain post list (the home page). */
export async function loadListMedia(ctx: SiteContext, items: PublishedListEntry[]): Promise<MediaMap> {
  return getPublicMedia(container().db, [...new Set(items.map((i) => i.featuredMediaId).filter(isUuidString))], ctx.site.siteId);
}

function toBlockEntry(ctx: SiteContext, media: MediaMap, i: PublishedListEntry): BlockEntrySummary {
  const img = i.featuredMediaId ? resolveImageFrom(media, urlFor, i.featuredMediaId) : null;
  const webp = img?.sources?.find((s) => s.type === "image/webp");
  return {
    title: i.title,
    href: `${ctx.base}${i.path}`,
    summary: i.summary ?? i.description,
    date: i.publishedAt,
    image: img
      ? {
          src: img.src,
          alt: media.get(i.featuredMediaId!)?.alt ?? "",
          ...(img.width ? { width: img.width } : {}),
          ...(img.height ? { height: img.height } : {}),
          ...(webp ? { srcSet: webp.srcSet, sizes: "(min-width: 1024px) 33vw, 100vw" } : {}),
        }
      : null,
  };
}
