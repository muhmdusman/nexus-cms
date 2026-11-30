import type { Database } from "@nexus-cms/core";
import { kindForMime } from "./detect.ts";
import type { MediaRepository, ReadyInput, UploadRecord } from "./repository.ts";

interface UploadRow {
  id: string;
  organization_id: string;
  site_id: string;
  created_by: string;
  quarantine_key: string;
  declared_filename: string;
  declared_mime: string;
  declared_size: string | number; // bigint arrives as a string
  status: string;
}

/** MediaRepository over the public.media_* tables. All writes use the service role (server-owned data). */
export class PostgresMediaRepository implements MediaRepository {
  readonly #db: Database;

  constructor(options: { db: Database }) {
    this.#db = options.db;
  }

  getUpload(uploadId: string): Promise<UploadRecord | null> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query<UploadRow>(
        `select id, organization_id, site_id, created_by, quarantine_key, declared_filename, declared_mime, declared_size, status
           from public.media_uploads where id = $1`,
        [uploadId],
      );
      const row = r.rows[0];
      return row
        ? {
            id: row.id,
            organizationId: row.organization_id,
            siteId: row.site_id,
            createdBy: row.created_by,
            quarantineKey: row.quarantine_key,
            declaredFilename: row.declared_filename,
            declaredMime: row.declared_mime,
            declaredSize: Number(row.declared_size),
            status: row.status,
          }
        : null;
    });
  }

  ensureAsset(upload: UploadRecord): Promise<{ assetId: string; status: string }> {
    return this.#db.asService(async (tx) => {
      const r = await tx.query<{ id: string; status: string }>(
        `insert into public.media_assets (site_id, organization_id, upload_id, kind, status, filename, created_by)
         values ($1, $2, $3, $6::public.media_kind, 'PROCESSING', $4, $5)
         on conflict (upload_id) do update set updated_at = now()
         returning id, status`,
        [upload.siteId, upload.organizationId, upload.id, upload.declaredFilename, upload.createdBy, kindForMime(upload.declaredMime) ?? "other"],
      );
      const row = r.rows[0];
      if (!row) throw new Error("ensureAsset returned no row");
      return { assetId: row.id, status: row.status };
    });
  }

  async markProcessing(uploadId: string, assetId: string): Promise<void> {
    await this.#db.asService(async (tx) => {
      await tx.query(`update public.media_uploads set status = 'PROCESSING' where id = $1`, [uploadId]);
      await tx.query(`update public.media_assets set status = 'PROCESSING' where id = $1 and status = 'FAILED'`, [assetId]);
    });
  }

  markReady(input: ReadyInput): Promise<void> {
    return this.#db.asService(async (tx) => {
      await tx.query(
        `update public.media_assets
            set status = 'READY', kind = $9::public.media_kind, filename = $2, mime_type = $3, size_bytes = $4, width = $5, height = $6,
                checksum_sha256 = $7, metadata = $8::jsonb, rejection_reason = null, duration_seconds = $10,
                alt_text = coalesce(alt_text, case when $9 = 'image' then regexp_replace(regexp_replace($2, '[.][^.]+$', ''), '[-_]+', ' ', 'g') end)
          where id = $1`,
        [
          input.assetId,
          input.filename,
          input.mimeType,
          input.sizeBytes,
          input.width,
          input.height,
          input.checksumSha256,
          JSON.stringify(input.metadata),
          input.kind,
          input.durationSeconds,
        ],
      );
      await tx.query(`delete from public.media_variants where asset_id = $1`, [input.assetId]);
      for (const v of input.variants) {
        await tx.query(
          `insert into public.media_variants (asset_id, site_id, organization_id, variant, format, width, height, size_bytes, storage_key, checksum_sha256)
           select a.id, a.site_id, a.organization_id, $2, $3, $4, $5, $6, $7, $8 from public.media_assets a where a.id = $1`,
          [input.assetId, v.variant, v.format, v.width, v.height, v.sizeBytes, v.storageKey, v.checksumSha256],
        );
      }
      await tx.query(`update public.media_uploads set status = 'READY' where id = $1`, [input.uploadId]);
    });
  }

  markRejected(assetId: string, uploadId: string, reason: string): Promise<void> {
    return this.#finish("REJECTED", assetId, uploadId, reason);
  }

  markFailed(assetId: string, uploadId: string, reason: string): Promise<void> {
    return this.#finish("FAILED", assetId, uploadId, reason);
  }

  #finish(status: "REJECTED" | "FAILED", assetId: string, uploadId: string, reason: string): Promise<void> {
    return this.#db.asService(async (tx) => {
      await tx.query(`update public.media_assets set status = $2::public.media_status, rejection_reason = $3 where id = $1`, [
        assetId,
        status,
        reason.slice(0, 500),
      ]);
      await tx.query(`update public.media_uploads set status = $2::public.media_status where id = $1`, [uploadId, status]);
    });
  }
}
