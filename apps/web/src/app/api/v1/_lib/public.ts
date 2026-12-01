import "server-only";
import { validateBlockData, type BlockEntrySummary } from "@nexus-cms/blocks";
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
import { isUuid, renderDocument, type Document } from "@nexus-cms/editor";
import { buildRenderOptions, collectMediaIds, collectReusableIds, resolveImageFrom, type MediaMap, type VariantRef } from "@/lib/render";
import { container } from "@/server/container";
import { ApiProblem, PUBLIC_SLUG_RE } from "@/server/api";
import { renderHtml } from "./render-html";

export interface PublicVariant {
  variant: string;
  format: string;
  width: number | null;
  height: number | null;
  url: string;
}

export interface PublicMedia {
  id: string;
  kind: string;
  filename: string;
  mimeType: string | null;
  sizeBytes: number | null;
  alt: string | null;
  variants: PublicVariant[];
}

export interface PublicSeo {
  seoTitle: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsIndex: boolean;
  robotsFollow: boolean;
  ogImageMediaId: string | null;
}

const urlFor = (v: Pick<VariantRef, "storageKey">): string | null => {
  try {
    return container().delivery.publicUrl(v.storageKey);
  } catch {
    return null; // not deliverable (originals, keys outside processed/)
  }
};

/** Absolute URL of a public site page. */
export const siteUrl = (org: string, site: string, path = ""): string =>
  `${container().config.NEXUS_APP_URL.replace(/\/$/, "")}/s/${org.toLowerCase()}/${site.toLowerCase()}${path === "/" ? "" : path}`;

/** Loads a public site by slugs or throws 404. Slugs that cannot exist are refused without a query. */
export async function requirePublicSite(org: string, site: string): Promise<PublicSite> {
  if (!PUBLIC_SLUG_RE.test(org) || !PUBLIC_SLUG_RE.test(site)) throw new ApiProblem("not_found", "Site not found");
  const s = await getPublicSite(container().db, { orgSlug: org, siteSlug: site });
  if (!s) throw new ApiProblem("not_found", "Site not found");
  return s;
}

export function serializeMedia(id: string, m: MediaMap extends Map<string, infer V> ? V : never): PublicMedia {
  const variants: PublicVariant[] = [];
  for (const v of m.variants) {
    const url = urlFor(v);
    if (url) variants.push({ variant: v.variant, format: v.format, width: v.width, height: v.height, url });
  }
  return { id, kind: m.kind, filename: m.filename, mimeType: m.mimeType, sizeBytes: m.sizeBytes, alt: m.alt, variants };
}

/** Public media of a site (READY, public, non-original variants only; enforced by the anonymous database role). */
export async function publicMediaMap(siteId: string, ids: string[]): Promise<MediaMap> {
  const unique = [...new Set(ids.filter((i) => isUuid(i)).map((i) => i.toLowerCase()))];
  return getPublicMedia(container().db, unique, siteId);
}

export function serializeSite(org: string, site: string, s: PublicSite, media: MediaMap) {
  const st = s.settings;
  const img = (id: string | null) => {
    const m = id ? media.get(id) : undefined;
    return id && m ? serializeMedia(id, m) : null;
  };
  return {
    siteId: s.siteId,
    name: s.name,
    organizationName: s.organizationName,
    description: st.description,
    locale: s.defaultLocale,
    url: siteUrl(org, site),
    logo: img(st.logoMediaId),
    navigation: st.navigation,
    footer: { text: st.footerText, links: st.footerLinks },
    theme: { key: st.themeKey },
    postsPerPage: st.postsPerPage,
    seo: {
      titleTemplate: st.seo.titleTemplate,
      defaultDescription: st.seo.defaultDescription,
      defaultOgImage: img(st.seo.defaultOgImageId),
      noindex: st.seo.noindexSite,
      organizationName: st.seo.organizationName,
      sameAs: st.seo.sameAs,
    },
  };
}

export const serializeListEntry = (org: string, site: string, e: PublishedListEntry) => ({
  entryId: e.entryId,
  typeKey: e.typeKey,
  title: e.title,
  slug: e.slug,
  path: e.path,
  url: siteUrl(org, site, e.path),
  summary: e.summary,
  description: e.description,
  featuredMediaId: e.featuredMediaId,
  publishedAt: e.publishedAt,
  updatedAt: e.updatedAt,
});

export const publicSeo = (seo: PublishedEntry["seo"]): PublicSeo => ({
  seoTitle: seo.seo_title ?? null,
  metaDescription: seo.meta_description ?? null,
  canonicalUrl: seo.canonical_url ?? null,
  robotsIndex: seo.robots_index ?? true,
  robotsFollow: seo.robots_follow ?? true,
  ogImageMediaId: seo.og_image_media_id ?? null,
});

/** Uuid strings anywhere in field values (media fields hold asset ids). Non-media ids simply do not match a public asset. */
function uuidsIn(value: unknown, out: Set<string>, depth = 0): Set<string> {
  if (depth > 8) return out;
  if (typeof value === "string" && isUuid(value)) out.add(value.toLowerCase());
  else if (Array.isArray(value)) value.forEach((v) => uuidsIn(v, out, depth + 1));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => uuidsIn(v, out, depth + 1));
  return out;
}

const usesBlocks = (doc: Document | null): boolean => {
  let found = false;
  const visit = (n: Document["content"][number]): void => {
    if (found) return;
    if (n.type === "block" || n.type === "reusableBlock") found = true;
    else n.content?.forEach(visit);
  };
  doc?.content.forEach(visit);
  return found;
};

export type PublicEntryResult =
  | { redirect: { destination: string; status: 301 | 302 | 307 | 308 } }
  | {
      entry: ReturnType<typeof serializeEntry>;
      related: Record<string, { entryId: string; typeKey: string; title: string; path: string; url: string }>;
      media: Record<string, PublicMedia>;
    };

function serializeEntry(org: string, site: string, e: PublishedEntry, relations: Record<string, string[]>, html: string | null | undefined) {
  const { relations: _r, ...fields } = e.fields;
  return {
    entryId: e.entryId,
    typeKey: e.typeKey,
    typeName: e.typeName,
    title: e.title,
    slug: e.slug,
    path: e.path,
    url: siteUrl(org, site, e.path),
    summary: e.summary,
    fields,
    relations,
    featuredMediaId: e.featuredMediaId,
    seo: publicSeo(e.seo),
    publishedAt: e.publishedAt,
    updatedAt: e.updatedAt,
    document: e.document,
    ...(html === undefined ? {} : { html }),
  };
}

/**
 * Resolves a public path to a published entry (with related summaries, media and optionally rendered HTML) or to
 * a redirect. Throws 404 for unknown sites and paths.
 */
export async function loadPublicEntry(org: string, site: string, segments: string[], options: { html: boolean }): Promise<PublicEntryResult> {
  const s = await requirePublicSite(org, site);
  const c = container();
  const resolved = await resolvePublicPath(c.db, { orgSlug: org, siteSlug: site, segments, validateBlock: validateBlockData });
  if (!resolved) throw new ApiProblem("not_found", "Nothing is published at this path");
  if (resolved.kind === "redirect") return { redirect: { destination: resolved.destination, status: resolved.status } };
  const e = resolved.entry;

  const relIds = [...new Set(Object.values(e.relations).flat())];
  const [summaries, reusable, recent] = await Promise.all([
    getPublishedSummaries(c.db, { orgSlug: org, siteSlug: site, ids: relIds }),
    getPublicBlocks(c.db, { orgSlug: org, siteSlug: site, ids: collectReusableIds(e.document) }),
    options.html && usesBlocks(e.document)
      ? listPublished(c.db, { orgSlug: org, siteSlug: site, type: "post", limit: 12 })
      : Promise.resolve({ items: [] as PublishedListEntry[], total: 0 }),
  ]);

  const { relations: _r, ...fieldValues } = e.fields;
  const fieldIds = [...uuidsIn(fieldValues, new Set())];
  const mediaIds = collectMediaIds(
    e.document,
    [e.featuredMediaId, e.seo.og_image_media_id ?? null, ...fieldIds, ...recent.items.map((r) => r.featuredMediaId)],
    reusable,
  );
  const media = await publicMediaMap(s.siteId, mediaIds);

  let html: string | null | undefined;
  if (options.html) {
    if (!e.document) html = null;
    else {
      const render = (v: VariantRef): string => urlFor(v) ?? "";
      const recentEntries: BlockEntrySummary[] = recent.items
        .filter((r) => r.entryId !== e.entryId)
        .map((r) => {
          const img = r.featuredMediaId ? resolveImageFrom(media, render, r.featuredMediaId) : null;
          return {
            title: r.title,
            href: siteUrl(org, site, r.path),
            summary: r.summary ?? r.description,
            date: r.publishedAt,
            image: img
              ? {
                  src: img.src,
                  alt: media.get(r.featuredMediaId!)?.alt ?? "",
                  ...(img.width ? { width: img.width } : {}),
                  ...(img.height ? { height: img.height } : {}),
                }
              : null,
          };
        });
      html = await renderHtml(
        renderDocument(
          e.document,
          buildRenderOptions({
            media,
            urlFor: render,
            reusableBlocks: reusable,
            recentEntries,
            siteName: s.name,
            resolveHref: (h) => (h.startsWith("/") && !h.startsWith("//") ? siteUrl(org, site, h) : h),
          }),
        ),
      );
    }
  }

  const related: Record<string, { entryId: string; typeKey: string; title: string; path: string; url: string }> = {};
  for (const [id, r] of summaries) related[id] = { entryId: id, typeKey: r.typeKey, title: r.title, path: r.path, url: siteUrl(org, site, r.path) };
  // Only published targets are exposed: ids of drafts would leak that they exist.
  const relations = Object.fromEntries(Object.entries(e.relations).map(([k, ids]) => [k, (Array.isArray(ids) ? ids : []).filter((id) => id in related)]));

  const mediaOut: Record<string, PublicMedia> = {};
  for (const [id, m] of media) {
    const sm = serializeMedia(id, m);
    if (sm.variants.length) mediaOut[id] = sm;
  }
  return { entry: serializeEntry(org, site, e, relations, html), related, media: mediaOut };
}
