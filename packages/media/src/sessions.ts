import { randomUUID } from "node:crypto";
import { err, ok, type Database, type JobQueue, type ObjectStorage, type Result, type UploadTarget } from "@nexus-cms/core";
import { kindForMime, mimeForExtension, sanitizeFilename } from "./detect.ts";
import { DEFAULT_POLICY, MEDIA_PROCESS_JOB } from "./process.ts";

export type SessionErrorCode = "invalid_input" | "forbidden" | "not_found" | "size_mismatch" | "wrong_state" | "not_uploaded";

export interface UploadSessionDeps {
  db: Database;
  quarantine: ObjectStorage;
  /** Image size limit. */
  maxBytes?: number;
  maxVideoBytes?: number;
  maxDocumentBytes?: number;
  /** When false, video uploads are refused up front with a clear message. */
  videoEnabled?: boolean;
  expiresInSeconds?: number;
}

export interface CreateSessionInput {
  userId: string;
  siteId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Step 1 of an upload. Runs the insert under the caller's identity so Row Level Security decides
 * whether they may upload to this site. Nothing is issued if the database denies the insert.
 */
export async function createUploadSession(
  deps: UploadSessionDeps,
  input: CreateSessionInput,
): Promise<Result<{ uploadId: string; target: UploadTarget }, SessionErrorCode>> {
  if (!UUID_RE.test(input.siteId)) return err("invalid_input", "siteId must be a uuid");
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) return err("invalid_input", "sizeBytes must be a positive integer");
  const filename = sanitizeFilename(input.filename);
  const expected = mimeForExtension(filename);
  if (!expected) return err("invalid_input", "this file type is not supported");
  if (input.mimeType.toLowerCase() !== expected && !(expected === "video/mp4" && input.mimeType.toLowerCase() === "video/x-m4v"))
    return err("invalid_input", "the file type does not match its extension");
  const kind = kindForMime(expected);
  if (kind === "video" && deps.videoEnabled === false) return err("invalid_input", "video uploads are not enabled on this server");
  const maxBytes =
    kind === "video"
      ? (deps.maxVideoBytes ?? DEFAULT_POLICY.maxVideoBytes)
      : kind === "document"
        ? (deps.maxDocumentBytes ?? DEFAULT_POLICY.maxDocumentBytes)
        : (deps.maxBytes ?? DEFAULT_POLICY.maxBytes);
  if (input.sizeBytes > maxBytes) return err("invalid_input", `${kind ?? "this"} files larger than ${Math.round(maxBytes / 1024 / 1024)} MB are not accepted`);

  const uploadId = randomUUID();
  const inserted = await deps.db
    .asUser(input.userId, async (tx) => {
      const site = await tx.query<{ organization_id: string }>(`select organization_id from public.sites where id = $1`, [input.siteId]);
      const organizationId = site.rows[0]?.organization_id;
      if (!organizationId) return null; // invisible under RLS: no access, or no such site
      const key = `quarantine/${organizationId}/${uploadId}/${filename}`;
      await tx.query(
        `insert into public.media_uploads (id, site_id, organization_id, created_by, quarantine_key, declared_filename, declared_mime, declared_size)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [uploadId, input.siteId, organizationId, input.userId, key, filename, expected, input.sizeBytes],
      );
      return key;
    })
    .catch((e: unknown) => {
      if (isPgCode(e, "42501")) return "denied" as const;
      throw e;
    });
  if (inserted === null || inserted === "denied") return err("forbidden", "you cannot upload to this site");

  const target = await deps.quarantine.createUploadTarget({
    key: inserted,
    contentType: expected,
    sizeBytes: input.sizeBytes,
    expiresInSeconds: deps.expiresInSeconds ?? 15 * 60,
  });
  return ok({ uploadId, target });
}

export interface CompleteDeps {
  db: Database;
  quarantine: ObjectStorage;
  queue: JobQueue;
}

/**
 * Step 2. The browser reports the upload finished. The server never trusts that: it re-reads the object
 * size from storage, then enqueues processing under an idempotency key so repeated calls are harmless.
 */
export async function completeUpload(deps: CompleteDeps, input: { userId: string; uploadId: string }): Promise<Result<{ status: string }, SessionErrorCode>> {
  if (!UUID_RE.test(input.uploadId)) return err("invalid_input", "uploadId must be a uuid");
  const upload = await deps.db.asUser(input.userId, async (tx) => {
    const r = await tx.query<{ quarantine_key: string; declared_size: string | number; status: string; created_by: string }>(
      `select quarantine_key, declared_size, status, created_by from public.media_uploads where id = $1`,
      [input.uploadId],
    );
    return r.rows[0] ?? null;
  });
  if (!upload) return err("not_found", "upload not found");
  if (upload.created_by !== input.userId) return err("forbidden", "only the uploader can complete this upload");
  if (upload.status !== "PENDING_UPLOAD" && upload.status !== "UPLOADED") return err("wrong_state", `upload is ${upload.status}`);

  const info = await deps.quarantine.head(upload.quarantine_key);
  if (!info) return err("not_uploaded", "the file has not arrived in storage");
  if (info.size !== Number(upload.declared_size)) {
    await deps.quarantine.delete(upload.quarantine_key);
    await deps.db.asService((tx) => tx.query(`update public.media_uploads set status = 'REJECTED' where id = $1`, [input.uploadId]));
    return err("size_mismatch", "the uploaded file size does not match the declared size");
  }
  await deps.db.asService((tx) =>
    tx.query(`update public.media_uploads set status = 'UPLOADED' where id = $1 and status = 'PENDING_UPLOAD'`, [input.uploadId]),
  );
  await deps.queue.enqueue({
    name: MEDIA_PROCESS_JOB,
    payload: { uploadId: input.uploadId },
    idempotencyKey: `${MEDIA_PROCESS_JOB}:${input.uploadId}`,
    maxAttempts: 5,
  });
  return ok({ status: "UPLOADED" });
}

export interface UploadStatus {
  status: string;
  assetId: string | null;
  rejectionReason: string | null;
}

/** Status for polling. Read under the caller's identity: another tenant's upload is simply not found. */
export async function getUploadStatus(db: Database, input: { userId: string; uploadId: string }): Promise<UploadStatus | null> {
  if (!UUID_RE.test(input.uploadId)) return null;
  return db.asUser(input.userId, async (tx) => {
    const r = await tx.query<{ status: string; asset_id: string | null; rejection_reason: string | null }>(
      `select u.status, a.id as asset_id, a.rejection_reason
         from public.media_uploads u left join public.media_assets a on a.upload_id = u.id
        where u.id = $1`,
      [input.uploadId],
    );
    const row = r.rows[0];
    return row ? { status: row.status, assetId: row.asset_id, rejectionReason: row.rejection_reason } : null;
  });
}

function isPgCode(e: unknown, code: string): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === code;
}
