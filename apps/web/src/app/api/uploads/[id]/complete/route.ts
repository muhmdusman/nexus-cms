import { completeUpload } from "@nexus-cms/media";
import { container } from "@/server/container";
import { rejectCrossOrigin } from "@/server/security";
import { getCurrentUser } from "@/server/session";
import { UPLOAD_ERROR_STATUS } from "@/server/http";

/** Step 2: the browser says the file is in storage. The server re-checks the stored size, then queues processing. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const refused = rejectCrossOrigin(request);
  if (refused) return refused;
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in required" }, { status: 401 });
  const { id } = await ctx.params;
  const c = container();
  const r = await completeUpload({ db: c.db, quarantine: c.quarantine, queue: c.queue }, { userId: user.id, uploadId: id });
  if (!r.ok) return Response.json({ error: r.error.message }, { status: UPLOAD_ERROR_STATUS[r.error.code] });
  return Response.json(r.value, { status: 202 });
}
