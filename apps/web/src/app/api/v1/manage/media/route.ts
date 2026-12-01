import { z } from "zod";
import { listMedia } from "@nexus-cms/media";
import { container } from "@/server/container";
import { json, paginationMeta, parsePagination, parseWith, queryObject, unwrap } from "@/server/api";
import { management } from "@/app/api/v1/_lib/server";
import { serializeMediaItem } from "@/app/api/v1/_lib/manage";

export const dynamic = "force-dynamic";

const filtersSchema = z.object({
  q: z.string().max(200).optional(),
  kind: z.enum(["image", "video", "document"]).optional(),
  status: z.enum(["ready", "processing", "failed"]).optional(),
});

/** Media library of the key's site, newest first (media:read). */
export function GET(request: Request): Promise<Response> {
  return management(request, "media:read", async (principal) => {
    const q = queryObject(new URL(request.url).searchParams);
    const page = parsePagination(q, { pageAligned: true });
    const f = parseWith(filtersSchema, { q: q.q, kind: q.kind, status: q.status }, "Invalid filter");
    const r = unwrap(await listMedia(container().db, principal.userId, { siteId: principal.siteId, ...f, page: page.page, pageSize: page.limit }));
    return json("management", { items: r.items.map(serializeMediaItem), pagination: paginationMeta(page, r.total) });
  });
}
