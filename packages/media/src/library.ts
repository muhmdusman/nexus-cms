import { err, ok, type Database, type ObjectStorage, type Result } from "@nexus-cms/core";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LibraryErrorCode = "invalid_input" | "forbidden" | "not_found" | "in_use";

export interface MediaListItem {
  id: string;
  kind: "image" | "video" | "document" | "other";
  status: string;
  filename: string;
  title: string | null;
  altText: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  rejectionReason: string | null;
  isPublic: boolean;
  createdAt: string;
  /** Variant name to use for thumbnails, when one exists. */
  thumbnail: string | null;
}

export interface MediaDetail extends MediaListItem {
  siteId: string;
  checksum: string | null;
  metadata: Record<string, unknown>;
  variants: { variant: string; format: string; width: number | null; height: number | null; sizeBytes: number; storageKey: string }[];
  usage: { entryId: string; title: string; status: string; field: string }[];
  inPublishedUse: boolean;
  canManage: boolean;
}

interface Row {
  id: string;
  site_id: string;
  kind: MediaListItem["kind"];
  status: string;
  filename: string;
  title: string | null;
  alt_text: string | null;
  mime_type: string | null;
  size_bytes: string | null;
  width: number | null;
  height: number | null;
  duration_seconds: string | null;
  rejection_reason: string | null;
  is_public: boolean;
  created_at: Date;
  thumb: string | null;
  total?: string;
}

const toItem = (r: Row): MediaListItem => ({
  id: r.id,
  kind: r.kind,
  status: r.status,
  filename: r.filename,
  title: r.title,
  altText: r.alt_text,
  mimeType: r.mime_type,
  sizeBytes: r.size_bytes === null ? null : Number(r.size_bytes),
  width: r.width,
  height: r.height,
  durationSeconds: r.duration_seconds === null ? null : Number(r.duration_seconds),
  rejectionReason: r.rejection_reason,
  isPublic: r.is_public,
  createdAt: r.created_at.toISOString(),
  thumbnail: r.thumb,
});

const SELECT = `select a.id, a.site_id, a.kind, a.status, a.filename, a.title, a.alt_text, a.mime_type, a.size_bytes, a.width, a.height, a.duration_seconds,
  a.rejection_reason, a.is_public, a.created_at,
  (select v.variant from public.media_variants v where v.asset_id = a.id and v.variant = 'thumbnail' and v.format = 'webp' limit 1) as thumb
  from public.media_assets a`;

export async function listMedia(
  db: Database,
  userId: string,
  input: {
    siteId: string;
    q?: string | undefined;
    kind?: string | undefined;
    status?: string | undefined;
    page?: number | undefined;
    pageSize?: number | undefined;
  },
): Promise<Result<{ items: MediaListItem[]; total: number; page: number; pageCount: number }, LibraryErrorCode>> {
  if (!UUID_RE.test(input.siteId)) return err("invalid_input", "siteId must be a uuid");
  const pageSize = Math.min(Math.max(Math.trunc(input.pageSize ?? 48), 1), 200);
  const page = Math.max(Math.trunc(input.page ?? 1), 1);
  const kind = input.kind && ["image", "video", "document"].includes(input.kind) ? input.kind : null;
  const status = input.status === "ready" ? "READY" : input.status === "processing" ? "PROCESSING" : input.status === "failed" ? "failed" : null;
  const q = input.q?.trim() ? `%${input.q.trim().replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
  const r = await db.asUser(userId, (tx) =>
    tx.query<Row>(
      `${SELECT.replace("from public.media_assets a", ", count(*) over () as total from public.media_assets a")}
        where a.site_id = $1 and ($2::text is null or a.kind::text = $2)
          and ($3::text is null or (case when $3 = 'failed' then a.status in ('FAILED', 'REJECTED') else a.status::text = $3 end))
          and ($4::text is null or a.filename ilike $4 or a.title ilike $4 or a.alt_text ilike $4)
        order by a.created_at desc, a.id limit $5 offset $6`,
      [input.siteId, kind, status, q, pageSize, (page - 1) * pageSize],
    ),
  );
  const total = Number(r.rows[0]?.total ?? 0);
  return ok({ items: r.rows.map(toItem), total, page, pageCount: Math.max(1, Math.ceil(total / pageSize)) });
}

export async function getMediaDetail(db: Database, userId: string, assetId: string): Promise<Result<MediaDetail, LibraryErrorCode>> {
  if (!UUID_RE.test(assetId)) return err("invalid_input", "assetId must be a uuid");
  const data = await db.asUser(userId, async (tx) => {
    const a = await tx.query<Row & { checksum_sha256: string | null; metadata: Record<string, unknown>; organization_id: string }>(
      `${SELECT.replace("from public.media_assets a", ", a.checksum_sha256, a.metadata, a.organization_id from public.media_assets a")} where a.id = $1`,
      [assetId],
    );
    const row = a.rows[0];
    if (!row) return null;
    const variants = await tx.query<{ variant: string; format: string; width: number | null; height: number | null; size_bytes: string; storage_key: string }>(
      `select variant, format, width, height, size_bytes, storage_key from public.media_variants where asset_id = $1 order by variant, format`,
      [assetId],
    );
    const usage = await tx.query<{ entry_id: string; title: string; status: string; field_path: string }>(
      `select u.entry_id, e.title, e.status, u.field_path from public.media_usage u join public.content_entries e on e.id = u.entry_id where u.asset_id = $1 order by e.title`,
      [assetId],
    );
    const flags = await tx.query<{ in_use: boolean; can_manage: boolean }>(
      `select public.media_in_published_use($1) as in_use, private.has_permission($2, $3, 'media.manage') as can_manage`,
      [assetId, row.organization_id, row.site_id],
    );
    return { row, variants: variants.rows, usage: usage.rows, flags: flags.rows[0]! };
  });
  if (!data) return err("not_found", "Media not found");
  return ok({
    ...toItem(data.row),
    siteId: data.row.site_id,
    checksum: data.row.checksum_sha256,
    metadata: data.row.metadata ?? {},
    variants: data.variants.map((v) => ({
      variant: v.variant,
      format: v.format,
      width: v.width,
      height: v.height,
      sizeBytes: Number(v.size_bytes),
      storageKey: v.storage_key,
    })),
    usage: data.usage.map((u) => ({ entryId: u.entry_id, title: u.title, status: u.status, field: u.field_path })),
    inPublishedUse: data.flags.in_use,
    canManage: data.flags.can_manage,
  });
}

/** Edits the descriptive fields. Status, storage and visibility are server-owned and cannot be changed here. */
export async function updateMedia(
  db: Database,
  userId: string,
  input: { assetId: string; title?: string | null; altText?: string | null },
): Promise<Result<{ updated: true }, LibraryErrorCode>> {
  if (!UUID_RE.test(input.assetId)) return err("invalid_input", "assetId must be a uuid");
  const title = input.title === undefined ? undefined : input.title?.trim() || null;
  const alt = input.altText === undefined ? undefined : input.altText?.trim() || null;
  if ((title?.length ?? 0) > 200) return err("invalid_input", "Title must be at most 200 characters");
  if ((alt?.length ?? 0) > 300) return err("invalid_input", "Alt text must be at most 300 characters");
  const r = await db.asUser(userId, (tx) =>
    tx.query(
      `update public.media_assets set title = case when $2::boolean then $3 else title end, alt_text = case when $4::boolean then $5 else alt_text end where id = $1`,
      [input.assetId, title !== undefined, title ?? null, alt !== undefined, alt ?? null],
    ),
  );
  return r.rowCount === 1 ? ok({ updated: true as const }) : err("forbidden", "You cannot edit this media item");
}

/**
 * Deletes an asset and its stored files. Refused while a live page or the site settings still use it, so a
 * deletion can never break the public site. Draft references are removed with the asset.
 */
export async function deleteMedia(
  deps: { db: Database; processed: ObjectStorage; quarantine: ObjectStorage },
  userId: string,
  assetId: string,
): Promise<Result<{ deleted: true; files: number }, LibraryErrorCode>> {
  const d = await getMediaDetail(deps.db, userId, assetId);
  if (!d.ok) return d;
  if (!d.value.canManage) return err("forbidden", "You cannot delete media on this site");
  if (d.value.inPublishedUse) return err("in_use", "This file is used by published content or the site settings. Remove it there first.");
  const quarantineKey = await deps.db.asService(async (tx) => {
    const r = await tx.query<{ quarantine_key: string }>(
      `select u.quarantine_key from public.media_uploads u join public.media_assets a on a.upload_id = u.id where a.id = $1`,
      [assetId],
    );
    return r.rows[0]?.quarantine_key ?? null;
  });
  const deleted = await deps.db.asUser(userId, async (tx) => {
    // Draft entries stop pointing at it; featured-image columns are cleared by the foreign key.
    const r = await tx.query(`delete from public.media_assets where id = $1`, [assetId]);
    if (r.rowCount === 1) {
      await tx.query(`select public.record_audit(s.organization_id, s.id, 'media.delete', 'media_asset', $1, $3::jsonb) from public.sites s where s.id = $2`, [
        assetId,
        d.value.siteId,
        JSON.stringify({ filename: d.value.filename }),
      ]);
    }
    return r.rowCount;
  });
  if (deleted !== 1) return err("forbidden", "You cannot delete media on this site");
  let files = 0;
  for (const v of d.value.variants) {
    await deps.processed.delete(v.storageKey);
    files++;
  }
  if (quarantineKey) await deps.quarantine.delete(quarantineKey);
  return ok({ deleted: true as const, files });
}

/** Removes processed files that no asset references any more (left behind by crashes). Worker maintenance. */
export async function cleanupOrphanedFiles(
  deps: { db: Database; processed: ObjectStorage },
  options: { olderThanMs?: number; now?: Date } = {},
): Promise<number> {
  const all = await deps.processed.list("processed/");
  const cutoff = (options.now ?? new Date()).getTime() - (options.olderThanMs ?? 24 * 3600 * 1000);
  const old = all.filter((o) => o.lastModified.getTime() < cutoff);
  if (old.length === 0) return 0;
  const known = await deps.db.asService((tx) =>
    tx.query<{ storage_key: string }>(`select storage_key from public.media_variants where storage_key = any($1::text[])`, [old.map((o) => o.key)]),
  );
  const keep = new Set(known.rows.map((r) => r.storage_key));
  let removed = 0;
  for (const o of old) {
    if (keep.has(o.key)) continue;
    await deps.processed.delete(o.key);
    removed++;
  }
  return removed;
}
