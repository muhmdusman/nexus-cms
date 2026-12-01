import { findVariantForUser } from "@nexus-cms/content";
import { container } from "@/server/container";
import { getCurrentUser } from "@/server/session";
import { rangedResponse } from "../../range";

export const dynamic = "force-dynamic";

const IMAGE_VARIANTS = new Set(["thumbnail", "small", "medium", "large", "poster"]);
const IMAGE_FORMATS = new Set(["webp", "avif"]);
/** Formats a "file" (document) variant can have. Documents are stored as uploaded. */
const FILE_FORMATS = ["pdf"];
const MIME: Record<string, string> = { webp: "image/webp", avif: "image/avif", mp4: "video/mp4", pdf: "application/pdf" };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });

/** `filename*` per RFC 6266/5987 plus an ASCII fallback. */
function attachment(storageKey: string): string {
  const name = decodeURIComponent(storageKey.split("/").pop() ?? "download");
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Processed media for signed-in members (dashboard, editor, preview). Access is decided by the database for the
 * current user (RLS); originals and unprocessed uploads are never served. Variants:
 * - thumbnail/small/medium/large/poster: images, `?format=webp|avif` (default webp)
 * - video: the transcoded MP4, with Range support for seeking
 * - file: a document as uploaded, always as a download
 */
async function serve(request: Request, ctx: { params: Promise<{ assetId: string; variant: string }> }, method: "GET" | "HEAD"): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in required", { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const { assetId, variant } = await ctx.params;
  if (!UUID_RE.test(assetId)) return notFound();
  const c = container();

  let found: { storageKey: string; format: string } | null = null;
  if (IMAGE_VARIANTS.has(variant)) {
    const requested = new URL(request.url).searchParams.get("format") ?? "webp";
    if (!IMAGE_FORMATS.has(requested)) return new Response("Unsupported format", { status: 400 });
    found = await findVariantForUser(c.db, user.id, assetId, variant, requested);
    // Some outputs (video posters) exist only as WebP: fall back rather than break the image.
    if (!found && requested !== "webp") found = await findVariantForUser(c.db, user.id, assetId, variant, "webp");
  } else if (variant === "video") {
    found = await findVariantForUser(c.db, user.id, assetId, "video", "mp4");
  } else if (variant === "file") {
    for (const f of FILE_FORMATS) {
      found = await findVariantForUser(c.db, user.id, assetId, "file", f);
      if (found) break;
    }
  } else {
    return notFound();
  }
  if (!found) return notFound();

  const object = await c.processed.get(found.storageKey);
  if (!object) return notFound();

  const headers: Record<string, string> = {
    "Content-Type": MIME[found.format] ?? object.contentType ?? "application/octet-stream",
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
    // Opened directly, a file can never run script in this origin (matters for PDFs and SVG-derived output).
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    Vary: "Cookie",
  };
  if (variant === "file") headers["Content-Disposition"] = attachment(found.storageKey);
  return rangedResponse(object.body, request.headers.get("range"), headers, method);
}

export function GET(request: Request, ctx: { params: Promise<{ assetId: string; variant: string }> }): Promise<Response> {
  return serve(request, ctx, "GET");
}

export function HEAD(request: Request, ctx: { params: Promise<{ assetId: string; variant: string }> }): Promise<Response> {
  return serve(request, ctx, "HEAD");
}
