import { z } from "zod";
import { createUploadSession } from "@nexus-cms/media";
import { container } from "@/server/container";
import { UPLOAD_ERROR_STATUS } from "@/server/http";
import { allow, rejectCrossOrigin } from "@/server/security";
import { getCurrentUser } from "@/server/session";

const body = z.object({
  siteId: z.string(),
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(100),
  sizeBytes: z.number().int().positive(),
});

/** Step 1 of an upload: the database decides (via Row Level Security) whether this user may upload to this site. */
export async function POST(request: Request): Promise<Response> {
  const refused = rejectCrossOrigin(request);
  if (refused) return refused;
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to upload files" }, { status: 401 });
  if (!(await allow(`upload:${user.id}`, 60, 60))) return Response.json({ error: "Too many uploads. Wait a minute." }, { status: 429 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid upload request" }, { status: 400 });

  const c = container();
  // Per-kind limits and the video switch come from configuration (images, videos and PDFs have separate caps).
  const r = await createUploadSession({ db: c.db, quarantine: c.quarantine, ...c.uploadLimits }, { userId: user.id, ...parsed.data });
  if (!r.ok) return Response.json({ error: r.error.message }, { status: UPLOAD_ERROR_STATUS[r.error.code] });
  return Response.json({ uploadId: r.value.uploadId, target: { url: r.value.target.url, method: r.value.target.method, headers: r.value.target.headers } });
}
