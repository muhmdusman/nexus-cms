import type { Database } from "@nexus-cms/core";
import { validateDocument } from "@nexus-cms/editor";
import type { PublishedArticle, PublishedListItem } from "./types.ts";

/**
 * Public reads for the published website. They run as the anonymous database role and only call
 * SECURITY DEFINER functions that return frozen snapshots. Drafts are unreachable from here.
 */
export async function getPublishedArticle(db: Database, input: { orgSlug: string; siteSlug: string; slug: string; locale?: string }): Promise<PublishedArticle | null> {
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

export async function listPublishedArticles(db: Database, input: { orgSlug: string; siteSlug: string; limit?: number; offset?: number }): Promise<{ siteName: string; items: PublishedListItem[] } | null> {
  return db.asAnonymous(async (tx) => {
    const site = await tx.query<{ name: string }>(`select name from public.get_public_site($1, $2)`, [input.orgSlug, input.siteSlug]);
    if (!site.rows[0]) return null;
    const rows = await tx.query<{ entry_id: string; title: string; slug: string; description: string | null; featured_media_id: string | null; published_at: Date }>(
      `select * from public.list_published_entries($1, $2, 'post', $3, $4)`,
      [input.orgSlug, input.siteSlug, input.limit ?? 20, input.offset ?? 0],
    );
    return {
      siteName: site.rows[0].name,
      items: rows.rows.map((r) => ({ entryId: r.entry_id, title: r.title, slug: r.slug, description: r.description, featuredMediaId: r.featured_media_id, publishedAt: r.published_at.toISOString() })),
    };
  });
}

/**
 * Whether a processed object may be served to the public: it must be a non-original variant of a READY,
 * public asset. Enforced by the database (row level security for anon), not by key naming conventions.
 */
export async function findPublicVariant(db: Database, storageKey: string): Promise<{ format: string; variant: string; checksum: string | null } | null> {
  const r = await db.asAnonymous((tx) => tx.query<{ format: string; variant: string; checksum_sha256: string | null }>(`select format, variant, checksum_sha256 from public.media_variants where storage_key = $1`, [storageKey]));
  const row = r.rows[0];
  return row ? { format: row.format, variant: row.variant, checksum: row.checksum_sha256 } : null;
}

/** Variant lookup for an authenticated editor (any READY variant they can read, used for dashboard previews). */
export async function findVariantForUser(db: Database, userId: string, assetId: string, variant: string, format: string): Promise<{ storageKey: string; format: string } | null> {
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
