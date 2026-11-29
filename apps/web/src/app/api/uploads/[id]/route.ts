import { getUploadStatus } from "@nexus-cms/media";
import { container } from "@/server/container";
import { getCurrentUser } from "@/server/session";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in required" }, { status: 401 });
  const { id } = await ctx.params;
  const status = await getUploadStatus(container().db, { userId: user.id, uploadId: id });
  if (!status) return Response.json({ error: "Upload not found" }, { status: 404 });
  return Response.json(status, { headers: { "Cache-Control": "private, no-store" } });
}
