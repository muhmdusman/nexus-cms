import { normalizePath } from "@nexus-cms/seo";
import type { Database } from "@nexus-cms/core";
import { validateDocument, type Document, type ValidateOptions } from "@nexus-cms/editor";
import { parseSiteSettings, type SiteSettings } from "./sites.ts";
import type { PublishedArticle, PublishedListItem } from "./types.ts";

/**
 * Public reads for the published website. They run as the anonymous database role and only call
 * SECURITY DEFINER functions that return frozen snapshots. Drafts are unreachable from here.
 */
export async function getPublishedArticle(
  db: Database,
  input: { orgSlug: string; siteSlug: string; slug: string; locale?: string },
): Promise<PublishedArticle | null> {
  const res = await db.asAnonymous((tx) =>
    tx.query<{
      entry_id: string;
      site_name: string;
      title: string;
      slug: string;
      fields: Record<string, unknown>;
      document: unknown;
      seo: PublishedArticle["seo"];
      published_at: Date;
      updated_at: Date;
    }>(`select * from public.get_published_entry($1, $2, 'post', $3, $4)`, [input.orgSlug, input.siteSlug, input.slug, input.locale ?? "en"]),
  );
  const r = res.rows[0];
  if (!r) return null;
  const doc = validateDocument(r.document);
  if (!doc.ok) return null; // never render a document that fails validation
  const featured = r.fields?.featuredMediaId;
  return {
    entryId: r.entry_id,
    siteName: r.site_name,
    title: r.title,
    slug: r.slug,
    document: doc.value,
    seo: r.seo ?? {},
    featuredMediaId: typeof featured === "string" ? featured : null,
    publishedAt: r.published_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function listPublishedArticles(
  db: Database,
  input: { orgSlug: string; siteSlug: string; limit?: number; offset?: number },
): Promise<{ siteName: string; items: PublishedListItem[] } | null> {
  return db.asAnonymous(async (tx) => {
    const site = await tx.query<{ name: string }>(`select name from public.get_public_site($1, $2)`, [input.orgSlug, input.siteSlug]);
    if (!site.rows[0]) return null;
    const rows = await tx.query<{
      entry_id: string;
      title: string;
      slug: string;
      description: string | null;
      featured_media_id: string | null;
      published_at: Date;
    }>(`select * from public.list_published_entries($1, $2, 'post', $3, $4)`, [input.orgSlug, input.siteSlug, input.limit ?? 20, input.offset ?? 0]);
    return {
      siteName: site.rows[0].name,
      items: rows.rows.map((r) => ({
        entryId: r.entry_id,
        title: r.title,
        slug: r.slug,
        description: r.description,
        featuredMediaId: r.featured_media_id,
        publishedAt: r.published_at.toISOString(),
      })),
    };
  });
}

/**
 * Whether a processed object may be served to the public: it must be a non-original variant of a READY,
 * public asset. Enforced by the database (row level security for anon), not by key naming conventions.
 */
export async function findPublicVariant(db: Database, storageKey: string): Promise<{ format: string; variant: string; checksum: string | null } | null> {
  const r = await db.asAnonymous((tx) =>
    tx.query<{ format: string; variant: string; checksum_sha256: string | null }>(
      `select format, variant, checksum_sha256 from public.media_variants where storage_key = $1`,
      [storageKey],
    ),
  );
  const row = r.rows[0];
  return row ? { format: row.format, variant: row.variant, checksum: row.checksum_sha256 } : null;
}

/** Variant lookup for an authenticated editor (any READY variant they can read, used for dashboard previews). */
export async function findVariantForUser(
  db: Database,
  userId: string,
  assetId: string,
  variant: string,
  format: string,
): Promise<{ storageKey: string; format: string } | null> {
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ storage_key: string; format: string }>(
      `select v.storage_key, v.format from public.media_variants v join public.media_assets a on a.id = v.asset_id
        where v.asset_id = $1 and v.variant = $2 and v.format = $3 and a.status = 'READY'`,
      [assetId, variant, format],
    ),
  );
  const row = r.rows[0];
  return row ? { storageKey: row.storage_key, format: row.format } : null;
}

export interface PublicVariantInfo {
  variant: string;
  format: string;
  width: number | null;
  height: number | null;
  storageKey: string;
}

/**
 * Public variants for a set of assets, grouped by asset id. Reads as the anonymous role, so only
 * non-original variants of READY, public assets can ever appear.
 */
export async function getPublicImages(db: Database, assetIds: string[]): Promise<Map<string, PublicVariantInfo[]>> {
  const out = new Map<string, PublicVariantInfo[]>();
  if (assetIds.length === 0) return out;
  const r = await db.asAnonymous((tx) =>
    tx.query<{ asset_id: string; variant: string; format: string; width: number | null; height: number | null; storage_key: string }>(
      `select asset_id, variant, format, width, height, storage_key from public.media_variants where asset_id = any($1::uuid[])`,
      [assetIds],
    ),
  );
  for (const row of r.rows) {
    const list = out.get(row.asset_id) ?? [];
    list.push({ variant: row.variant, format: row.format, width: row.width, height: row.height, storageKey: row.storage_key });
    out.set(row.asset_id, list);
  }
  return out;
}

// ---------------------------------------------------------------------------- generic public delivery

export interface PublicSite {
  siteId: string;
  organizationId: string;
  name: string;
  organizationName: string;
  defaultLocale: string;
  settings: SiteSettings;
}

export async function getPublicSite(db: Database, input: { orgSlug: string; siteSlug: string }): Promise<PublicSite | null> {
  const r = await db.asAnonymous((tx) =>
    tx.query<{ site_id: string; organization_id: string; name: string; organization_name: string; default_locale: string; settings: unknown }>(
      `select * from public.get_public_site_info($1, $2)`,
      [input.orgSlug, input.siteSlug],
    ),
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    siteId: row.site_id,
    organizationId: row.organization_id,
    name: row.name,
    organizationName: row.organization_name,
    defaultLocale: row.default_locale,
    settings: parseSiteSettings(row.settings),
  };
}

export interface PublishedEntry {
  entryId: string;
  typeKey: string;
  typeName: string;
  hasBody: boolean;
  title: string;
  slug: string;
  path: string;
  summary: string | null;
  document: Document | null;
  fields: Record<string, unknown>;
  relations: Record<string, string[]>;
  featuredMediaId: string | null;
  seo: PublishedArticle["seo"] & { focus_keyword?: string | null };
  publishedAt: string;
  updatedAt: string;
}

export type ResolvedPath = { kind: "entry"; entry: PublishedEntry } | { kind: "redirect"; destination: string; status: 301 | 302 | 307 | 308 } | null;

const SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Resolves a public path. `/slug` is looked up among root-prefix types (posts, pages, landing pages),
 * `/prefix/slug` among the type with that prefix. Unknown paths fall back to the site's redirects.
 */
export async function resolvePublicPath(
  db: Database,
  input: { orgSlug: string; siteSlug: string; segments: string[]; validateBlock?: NonNullable<ValidateOptions["validateBlock"]> },
): Promise<ResolvedPath> {
  const segs = input.segments.map((s) => s.toLowerCase());
  if (segs.length >= 1 && segs.length <= 2 && segs.every((s) => SEGMENT_RE.test(s))) {
    const [prefix, slug] = segs.length === 1 ? ["", segs[0]!] : [segs[0]!, segs[1]!];
    const r = await db.asAnonymous((tx) =>
      tx.query<{
        entry_id: string;
        type_key: string;
        type_name: string;
        has_body: boolean;
        title: string;
        slug: string;
        path: string;
        fields: Record<string, unknown>;
        document: unknown;
        seo: PublishedEntry["seo"];
        published_at: Date;
        updated_at: Date;
      }>(`select * from public.get_published_by_path($1, $2, $3, $4)`, [input.orgSlug, input.siteSlug, prefix, slug]),
    );
    const row = r.rows[0];
    if (row) {
      let document: Document | null = null;
      if (row.document !== null) {
        const d = validateDocument(row.document, input.validateBlock ? { validateBlock: input.validateBlock } : {});
        if (!d.ok) return null; // never render a document that fails validation
        document = d.value;
      }
      const f = row.fields ?? {};
      const relations = (f.relations && typeof f.relations === "object" ? f.relations : {}) as Record<string, string[]>;
      return {
        kind: "entry",
        entry: {
          entryId: row.entry_id,
          typeKey: row.type_key,
          typeName: row.type_name,
          hasBody: row.has_body,
          title: row.title,
          slug: row.slug,
          path: row.path,
          summary: typeof f.summary === "string" ? f.summary : null,
          document,
          fields: f,
          relations,
          featuredMediaId: typeof f.featuredMediaId === "string" ? f.featuredMediaId : null,
          seo: row.seo ?? {},
          publishedAt: row.published_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        },
      };
    }
  }
  // Redirect sources are stored normalized (percent-encoded, see @nexus-cms/seo normalizePath). Segments may arrive
  // decoded or encoded, so decode them and normalize the same way before the lookup.
  const decoded = input.segments.map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  });
  const lookupPath = normalizePath(`/${decoded.join("/")}`);
  if (!lookupPath || lookupPath.length > 2048) return null;
  const red = await db.asAnonymous((tx) =>
    tx.query<{ destination: string; type: string }>(`select * from public.find_public_redirect($1, $2, $3)`, [input.orgSlug, input.siteSlug, lookupPath]),
  );
  const rr = red.rows[0];
  if (rr) return { kind: "redirect", destination: rr.destination, status: Number(rr.type) as 301 | 302 | 307 | 308 };
  return null;
}

export interface PublishedListEntry {
  entryId: string;
  typeKey: string;
  title: string;
  slug: string;
  path: string;
  summary: string | null;
  description: string | null;
  featuredMediaId: string | null;
  publishedAt: string;
  updatedAt: string;
}

export async function listPublished(
  db: Database,
  input: { orgSlug: string; siteSlug: string; type?: string | null; relation?: string | null; target?: string | null; limit?: number; offset?: number },
): Promise<{ items: PublishedListEntry[]; total: number }> {
  const r = await db.asAnonymous((tx) =>
    tx.query<{
      entry_id: string;
      type_key: string;
      title: string;
      slug: string;
      path: string;
      summary: string | null;
      description: string | null;
      featured_media_id: string | null;
      published_at: Date;
      updated_at: Date;
      total: string;
    }>(`select * from public.list_published($1, $2, $3, $4, $5, $6, $7)`, [
      input.orgSlug,
      input.siteSlug,
      input.type ?? null,
      input.relation ?? null,
      input.target && /^[0-9a-f-]{36}$/i.test(input.target) ? input.target : null,
      input.limit ?? 20,
      input.offset ?? 0,
    ]),
  );
  return {
    total: Number(r.rows[0]?.total ?? 0),
    items: r.rows.map((x) => ({
      entryId: x.entry_id,
      typeKey: x.type_key,
      title: x.title,
      slug: x.slug,
      path: x.path,
      summary: x.summary,
      description: x.description,
      featuredMediaId: x.featured_media_id,
      publishedAt: x.published_at.toISOString(),
      updatedAt: x.updated_at.toISOString(),
    })),
  };
}

/** Titles and paths of published entries (categories, tags, authors referenced by a post). Unpublished ones are omitted. */
export async function getPublishedSummaries(
  db: Database,
  input: { orgSlug: string; siteSlug: string; ids: string[] },
): Promise<Map<string, { typeKey: string; title: string; path: string; fields: Record<string, unknown> }>> {
  const out = new Map<string, { typeKey: string; title: string; path: string; fields: Record<string, unknown> }>();
  const ids = input.ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i));
  if (!ids.length) return out;
  const r = await db.asAnonymous((tx) =>
    tx.query<{ entry_id: string; type_key: string; title: string; path: string; fields: Record<string, unknown> }>(
      `select * from public.get_published_summaries($1, $2, $3::uuid[])`,
      [input.orgSlug, input.siteSlug, ids],
    ),
  );
  for (const x of r.rows) out.set(x.entry_id, { typeKey: x.type_key, title: x.title, path: x.path, fields: x.fields });
  return out;
}

export async function listSitemapEntries(
  db: Database,
  input: { orgSlug: string; siteSlug: string },
): Promise<{ path: string; typeKey: string; updatedAt: string; featuredMediaId: string | null }[]> {
  const r = await db.asAnonymous((tx) =>
    tx.query<{ path: string; type_key: string; updated_at: Date; featured_media_id: string | null }>(`select * from public.list_sitemap_entries($1, $2)`, [
      input.orgSlug,
      input.siteSlug,
    ]),
  );
  return r.rows.map((x) => ({ path: x.path, typeKey: x.type_key, updatedAt: x.updated_at.toISOString(), featuredMediaId: x.featured_media_id }));
}

export async function getPublicBlocks(
  db: Database,
  input: { orgSlug: string; siteSlug: string; ids: string[] },
): Promise<Map<string, { blockType: string; data: Record<string, unknown> }>> {
  const out = new Map<string, { blockType: string; data: Record<string, unknown> }>();
  const ids = input.ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i));
  if (!ids.length) return out;
  const r = await db.asAnonymous((tx) =>
    tx.query<{ block_id: string; block_type: string; data: Record<string, unknown> }>(`select * from public.get_public_blocks($1, $2, $3::uuid[])`, [
      input.orgSlug,
      input.siteSlug,
      ids,
    ]),
  );
  for (const b of r.rows) out.set(b.block_id, { blockType: b.block_type, data: b.data });
  return out;
}

/** Public (non-original) variants and documents of assets, for videos and file attachments too. */
export async function getPublicMedia(
  db: Database,
  assetIds: string[],
  siteId: string,
): Promise<
  Map<string, { kind: string; filename: string; mimeType: string | null; sizeBytes: number | null; alt: string | null; variants: PublicVariantInfo[] }>
> {
  const out = new Map<
    string,
    { kind: string; filename: string; mimeType: string | null; sizeBytes: number | null; alt: string | null; variants: PublicVariantInfo[] }
  >();
  const ids = assetIds.filter((i) => /^[0-9a-f-]{36}$/i.test(i));
  if (!ids.length) return out;
  const r = await db.asAnonymous(async (tx) => {
    const assets = await tx.query<{ id: string; kind: string; filename: string; mime_type: string | null; size_bytes: string | null; alt_text: string | null }>(
      `select id, kind, filename, mime_type, size_bytes, alt_text from public.media_assets where id = any($1::uuid[]) and site_id = $2`,
      [ids, siteId],
    );
    const variants = await tx.query<{ asset_id: string; variant: string; format: string; width: number | null; height: number | null; storage_key: string }>(
      `select asset_id, variant, format, width, height, storage_key from public.media_variants where asset_id = any($1::uuid[]) and site_id = $2`,
      [ids, siteId],
    );
    return { assets: assets.rows, variants: variants.rows };
  });
  for (const a of r.assets)
    out.set(a.id, {
      kind: a.kind,
      filename: a.filename,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes === null ? null : Number(a.size_bytes),
      alt: a.alt_text,
      variants: [],
    });
  for (const v of r.variants)
    out.get(v.asset_id)?.variants.push({ variant: v.variant, format: v.format, width: v.width, height: v.height, storageKey: v.storage_key });
  return out;
}

/** Indexing settings of every site, for the application-wide robots.txt (sites live under /s/{org}/{site}). */
export async function listPublicRobots(db: Database): Promise<{ orgSlug: string; siteSlug: string; noindex: boolean; robotsExtra: string }[]> {
  const r = await db.asAnonymous((tx) =>
    tx.query<{ org_slug: string; site_slug: string; noindex: boolean; robots_extra: string }>(`select * from public.list_public_robots()`),
  );
  return r.rows.map((x) => ({ orgSlug: x.org_slug, siteSlug: x.site_slug, noindex: x.noindex, robotsExtra: x.robots_extra }));
}
