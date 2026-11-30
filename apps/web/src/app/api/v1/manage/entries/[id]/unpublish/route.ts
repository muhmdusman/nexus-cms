import { unpublishEntry } from "@nexus-cms/content";
import { container } from "@/server/container";
import { json, unwrap } from "@/server/api";
import { emitSafely, management } from "@/app/api/v1/_lib/server";
import { loadEntryForKey, serializeEntry } from "@/app/api/v1/_lib/manage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Takes a published entry offline (back to draft; content:publish) and emits `entry.unpublished`. 404 if it is not published. */
export function POST(request: Request, ctx: Ctx): Promise<Response> {
  return management(request, "content:publish", async (principal) => {
    const current = await loadEntryForKey(principal, (await ctx.params).id);
    unwrap(await unpublishEntry(container().db, principal.userId, current.id));
    await emitSafely(current.siteId, "entry.unpublished", { entryId: current.id, path: current.path });
    const entry = await loadEntryForKey(principal, current.id);
    return json("management", { entry: serializeEntry(entry) });
  });
}
