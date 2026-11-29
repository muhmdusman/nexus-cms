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
export async function listSiteMedia(db: Database, userId: string, siteId: string, options: { onlyReady?: boolean; limit?: number } = {}): Promise<ContentResult<MediaItem[]>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; filename: string; status: string; width: number | null; height: number | null; rejection_reason: string | null; created_at: Date }>(
      `select id, filename, status, width, height, rejection_reason, created_at from public.media_assets
        where site_id = $1 and ($2::boolean is false or status = 'READY') order by created_at desc limit $3`,
      [siteId, options.onlyReady === true, Math.min(options.limit ?? 100, 500)],
    ),
  );
  return ok(r.rows.map((m) => ({ id: m.id, filename: m.filename, status: m.status, width: m.width, height: m.height, rejectionReason: m.rejection_reason, createdAt: m.created_at.toISOString() })));
}
