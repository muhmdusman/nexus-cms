import type { Database, ObjectStorage } from "@nexus-cms/core";

/**
 * Retires uploads that never finished: the browser never completed the upload, or processing is stuck
 * past any retry. Removes the quarantine object and marks the upload FAILED so the UI stops waiting.
 * Safe to run repeatedly and concurrently with processing (it only touches uploads older than the cutoff).
 */
export async function cleanupAbandonedUploads(
  deps: { db: Database; quarantine: ObjectStorage },
  options: { olderThanMs?: number; limit?: number; now?: () => Date } = {},
): Promise<number> {
  const now = (options.now ?? (() => new Date()))();
  const cutoff = new Date(now.getTime() - (options.olderThanMs ?? 24 * 3600 * 1000));
  const stale = await deps.db.asService((tx) =>
    tx.query<{ id: string; quarantine_key: string }>(
      `select id, quarantine_key from public.media_uploads
        where status in ('PENDING_UPLOAD', 'UPLOADED', 'PROCESSING') and created_at < $1
        order by created_at limit $2`,
      [cutoff, options.limit ?? 100],
    ),
  );
  let cleaned = 0;
  for (const u of stale.rows) {
    await deps.quarantine.delete(u.quarantine_key);
    await deps.db.asService(async (tx) => {
      await tx.query(`update public.media_uploads set status = 'FAILED' where id = $1 and status in ('PENDING_UPLOAD', 'UPLOADED', 'PROCESSING')`, [u.id]);
      await tx.query(
        `update public.media_assets set status = 'FAILED', rejection_reason = 'upload did not complete' where upload_id = $1 and status = 'PROCESSING'`,
        [u.id],
      );
    });
    cleaned++;
  }
  return cleaned;
}
