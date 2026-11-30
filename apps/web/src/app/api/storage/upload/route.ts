import { container } from "@/server/container";

export const dynamic = "force-dynamic";

/**
 * Direct-upload endpoint for STORAGE_DRIVER=local-fs only (S3-compatible stores receive uploads themselves).
 * Authority comes from the signed URL, which fixes the key, exact size and content type.
 */
export async function PUT(request: Request): Promise<Response> {
  const storage = container().localUploads;
  if (!storage) return Response.json({ error: "Not found" }, { status: 404 });
  const q = new URL(request.url).searchParams;
  const params = {
    key: q.get("key") ?? "",
    contentType: q.get("ct") ?? "",
    sizeBytes: Number(q.get("size")),
    exp: Number(q.get("exp")),
    sig: q.get("sig") ?? "",
  };
  if (!Number.isSafeInteger(params.sizeBytes) || params.sizeBytes <= 0) return Response.json({ error: "Invalid upload URL" }, { status: 400 });
  // Refuse before reading the body: the signed size is the only size we accept.
  if (Number(request.headers.get("content-length")) !== params.sizeBytes)
    return Response.json({ error: "Body size differs from the signed size" }, { status: 413 });
  const body = new Uint8Array(await request.arrayBuffer());
  const r = await storage.acceptUpload(params, body, request.headers.get("content-type") ?? "");
  if (!r.ok) {
    const status = r.error.code === "expired" ? 410 : r.error.code === "size_mismatch" ? 413 : 403;
    return Response.json({ error: r.error.message }, { status });
  }
  return new Response(null, { status: 200 });
}
