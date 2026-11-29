import { findVariantForUser } from "@nexus-cms/content";
import { container } from "@/server/container";
import { getCurrentUser } from "@/server/session";

export const dynamic = "force-dynamic";
const VARIANTS = new Set(["thumbnail", "small", "medium", "large"]);
const MIME: Record<string, string> = { webp: "image/webp", avif: "image/avif" };

/** Dashboard previews of processed images. Access is decided by the database for the signed-in user. */
export async function GET(_request: Request, ctx: { params: Promise<{ assetId: string; variant: string }> }): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in required", { status: 401 });
  const { assetId, variant } = await ctx.params;
  if (!VARIANTS.has(variant)) return new Response("Not found", { status: 404 });
  const c = container();
  const found = await findVariantForUser(c.db, user.id, assetId, variant, "webp");
  if (!found) return new Response("Not found", { status: 404 });
  const object = await c.processed.get(found.storageKey);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(object.body), {
    headers: { "Content-Type": MIME[found.format] ?? "application/octet-stream", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}
