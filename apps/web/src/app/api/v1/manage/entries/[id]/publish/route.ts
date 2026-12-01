import { publishEntry } from "@nexus-cms/content";
import { container } from "@/server/container";
import { entryOptions } from "@/server/blocks";
import { json, unwrap } from "@/server/api";
import { emitSafely, management } from "@/app/api/v1/_lib/server";
import { loadEntryForKey, serializeEntry } from "@/app/api/v1/_lib/manage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Publishes the working copy as a new version (content:publish) and emits the `entry.published` webhook event. */
export function POST(request: Request, ctx: Ctx): Promise<Response> {
  return management(request, "content:publish", async (principal) => {
    const current = await loadEntryForKey(principal, (await ctx.params).id);
    const r = unwrap(await publishEntry(container().db, principal.userId, current.id, entryOptions));
    await emitSafely(current.siteId, "entry.published", { entryId: current.id, path: r.path, versionId: r.versionId });
    const entry = await loadEntryForKey(principal, current.id);
    return json("management", { versionId: r.versionId, path: r.path, entry: serializeEntry(entry) });
  });
}
