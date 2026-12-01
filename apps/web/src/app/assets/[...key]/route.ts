import { assertSafeKey, PROCESSED_PREFIX } from "@nexus-cms/core";
import { findPublicVariant } from "@nexus-cms/content";
import { container } from "@/server/container";
import { rangedResponse } from "@/app/api/media/range";

export const dynamic = "force-dynamic";
const MIME: Record<string, string> = {
  webp: "image/webp",
  avif: "image/avif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  mp4: "video/mp4",
  pdf: "application/pdf",
};

/**
 * Public asset delivery for local mode. Serves a processed object only if the database says it is a
 * non-original variant of a READY, public asset (anon row-level security), or if a valid signed URL is presented.
 * A CDN deployment replaces this route; the rules stay the same.
 */
export async function GET(request: Request, ctx: { params: Promise<{ key: string[] }> }): Promise<Response> {
  const parts = (await ctx.params).key.map((p) => decodeURIComponent(p));
  const key = parts.join("/");
  try {
    assertSafeKey(key);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!key.startsWith(PROCESSED_PREFIX)) return new Response("Not found", { status: 404 });

  const c = container();
  const url = new URL(request.url);
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig");
  const signed = sig !== null && c.delivery.verifySigned(key, exp, sig);
  const variant = signed ? null : await findPublicVariant(c.db, key);
  if (!signed && !variant) return new Response("Not found", { status: 404 });

  const object = await c.processed.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  const headers: Record<string, string> = {
    "Content-Type": MIME[ext] ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  if (signed) {
    headers["Cache-Control"] = "private, no-store";
    headers["Content-Disposition"] = "attachment";
  } else {
    headers["Cache-Control"] = "public, max-age=86400, stale-while-revalidate=604800";
    if (variant?.checksum) headers.ETag = `"${variant.checksum}"`;
  }
  // Range requests let browsers seek in videos and resume PDF downloads.
  return rangedResponse(object.body, request.headers.get("range"), headers);
}
