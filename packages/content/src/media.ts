import { ok, type Database } from "@nexus-cms/core";
import { fail, UUID_RE, type ContentResult } from "./errors.ts";

export interface MediaItem {
  id: string;
  filename: string;
  status: string;
  width: number | null;
  height: number | null;
  rejectionReason: string | null;
  createdAt: string;
}

/** Media assets of a site, newest first, as the signed-in user may see them (Row Level Security applies). */
export async function listSiteMedia(
  db: Database,
  userId: string,
  siteId: string,
  options: { onlyReady?: boolean; limit?: number } = {},
): Promise<ContentResult<MediaItem[]>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; filename: string; status: string; width: number | null; height: number | null; rejection_reason: string | null; created_at: Date }>(
      `select id, filename, status, width, height, rejection_reason, created_at from public.media_assets
        where site_id = $1 and ($2::boolean is false or status = 'READY') order by created_at desc limit $3`,
      [siteId, options.onlyReady === true, Math.min(options.limit ?? 100, 500)],
    ),
  );
  return ok(
    r.rows.map((m) => ({
      id: m.id,
      filename: m.filename,
      status: m.status,
      width: m.width,
      height: m.height,
      rejectionReason: m.rejection_reason,
      createdAt: m.created_at.toISOString(),
    })),
  );
}

export interface MediaRenderInfo {
  kind: string;
  filename: string;
  mimeType: string | null;
  sizeBytes: number | null;
  alt: string | null;
  variants: { variant: string; format: string; width: number | null; height: number | null; storageKey: string }[];
}

/** Ready media of a site as the signed-in user may see it (draft preview and the editor). */
export async function getMediaForUser(db: Database, userId: string, siteId: string, assetIds: string[]): Promise<Map<string, MediaRenderInfo>> {
  const out = new Map<string, MediaRenderInfo>();
  const ids = assetIds.filter((i) => UUID_RE.test(i));
  if (!UUID_RE.test(siteId) || ids.length === 0) return out;
  const r = await db.asUser(userId, async (tx) => {
    const a = await tx.query<{ id: string; kind: string; filename: string; mime_type: string | null; size_bytes: string | null; alt_text: string | null }>(
      `select id, kind, filename, mime_type, size_bytes, alt_text from public.media_assets where site_id = $1 and id = any($2::uuid[]) and status = 'READY'`,
      [siteId, ids],
    );
    const v = await tx.query<{ asset_id: string; variant: string; format: string; width: number | null; height: number | null; storage_key: string }>(
      `select asset_id, variant, format, width, height, storage_key from public.media_variants where site_id = $1 and asset_id = any($2::uuid[]) and variant <> 'original'`,
      [siteId, ids],
    );
    return { a: a.rows, v: v.rows };
  });
  for (const a of r.a)
    out.set(a.id, {
      kind: a.kind,
      filename: a.filename,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes === null ? null : Number(a.size_bytes),
      alt: a.alt_text,
      variants: [],
    });
  for (const v of r.v)
    out.get(v.asset_id)?.variants.push({ variant: v.variant, format: v.format, width: v.width, height: v.height, storageKey: v.storage_key });
  return out;
}
