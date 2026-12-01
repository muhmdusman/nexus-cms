import { renderBlock, type BlockEntrySummary, type BlockImage } from "@nexus-cms/blocks";
import type { MediaRenderInfo } from "@nexus-cms/content";
import { extractAssetIds, extractReusableBlockIds, isUuid, type Document, type RenderOptions, type ResolvedImage } from "@nexus-cms/editor";

export type MediaMap = Map<string, MediaRenderInfo>;
export type VariantRef = { assetId: string; variant: string; format: string; storageKey: string };

const byWidth = (a: { width: number | null }, b: { width: number | null }) => (a.width ?? 0) - (b.width ?? 0);
const IMAGE_SIZES = new Set(["small", "medium", "large", "poster"]);

/** Every media asset id a document needs: body nodes plus ids inside block data and reusable blocks. */
export function collectMediaIds(
  doc: Document | null,
  extra: Array<string | null | undefined> = [],
  reusable: Map<string, { data: Record<string, unknown> }> = new Map(),
): string[] {
  const ids = new Set<string>(doc ? extractAssetIds(doc) : []);
  for (const e of extra) if (e && isUuid(e)) ids.add(e.toLowerCase());
  const walk = (v: unknown, depth: number): void => {
    if (depth > 8) return;
    if (typeof v === "string" && isUuid(v)) ids.add(v.toLowerCase());
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  const visit = (n: Document["content"][number]): void => {
    if (n.type === "block") walk(n.attrs?.data, 0);
    n.content?.forEach(visit);
  };
  doc?.content.forEach(visit);
  for (const b of reusable.values()) walk(b.data, 0);
  return [...ids];
}

export function collectReusableIds(doc: Document | null): string[] {
  return doc ? extractReusableBlockIds(doc) : [];
}

/** Responsive image from an asset's processed variants (AVIF and WebP srcsets, intrinsic size). */
export function resolveImageFrom(media: MediaMap, urlFor: (v: VariantRef) => string, assetId: string): ResolvedImage | null {
  const m = media.get(assetId);
  if (!m) return null;
  const imgs = m.variants.filter((v) => IMAGE_SIZES.has(v.variant));
  const webp = imgs.filter((v) => v.format === "webp").sort(byWidth);
  if (webp.length === 0) return null;
  const main = webp.find((v) => v.variant === "medium") ?? webp.find((v) => v.variant === "poster") ?? webp[webp.length - 1]!;
  const sources: NonNullable<ResolvedImage["sources"]> = [];
  for (const [format, type] of [
    ["avif", "image/avif"],
    ["webp", "image/webp"],
  ] as const) {
    const set = imgs.filter((v) => v.format === format && v.width).sort(byWidth);
    if (set.length)
      sources.push({ type, srcSet: set.map((v) => `${urlFor({ assetId, ...v })} ${v.width}w`).join(", "), sizes: "(min-width: 768px) 720px, 100vw" });
  }
  return { src: urlFor({ assetId, ...main }), ...(main.width ? { width: main.width } : {}), ...(main.height ? { height: main.height } : {}), sources };
}

export function largestImage(media: MediaMap, assetId: string | null | undefined): VariantRef | null {
  const m = assetId ? media.get(assetId) : undefined;
  if (!m || !assetId) return null;
  const v = m.variants
    .filter((x) => x.format === "webp" && IMAGE_SIZES.has(x.variant))
    .sort(byWidth)
    .pop();
  return v ? { assetId, ...v } : null;
}

export interface RenderContextInput {
  media: MediaMap;
  urlFor: (v: VariantRef) => string;
  reusableBlocks?: Map<string, { blockType: string; data: Record<string, unknown> }>;
  recentEntries?: BlockEntrySummary[];
  siteName: string;
  /** Maps site-relative links in documents and blocks (e.g. "/about" -> "/s/org/site/about"). */
  resolveHref?: (href: string) => string;
}

/** Renderer options shared by the public site, the API and the draft preview. Only processed variants are used. */
export function buildRenderOptions(input: RenderContextInput): RenderOptions {
  const { media, urlFor } = input;
  const blockImage = (assetId: string): BlockImage | null => {
    const img = resolveImageFrom(media, urlFor, assetId);
    if (!img) return null;
    const webp = img.sources?.find((s) => s.type === "image/webp");
    return {
      src: img.src,
      alt: media.get(assetId)?.alt ?? "",
      ...(img.width ? { width: img.width } : {}),
      ...(img.height ? { height: img.height } : {}),
      ...(webp ? { srcSet: webp.srcSet, sizes: webp.sizes ?? "100vw" } : {}),
    };
  };
  const ctx = {
    resolveImage: blockImage,
    recentEntries: input.recentEntries ?? [],
    siteName: input.siteName,
    ...(input.resolveHref ? { resolveHref: input.resolveHref } : {}),
  };
  return {
    resolveImage: (id) => resolveImageFrom(media, urlFor, id),
    resolveVideo: (id) => {
      const m = media.get(id);
      const v = m?.variants.find((x) => x.variant === "video");
      if (!m || !v) return null;
      const poster = m.variants.find((x) => x.variant === "poster" && x.format === "webp");
      return {
        src: urlFor({ assetId: id, ...v }),
        type: "video/mp4",
        ...(poster ? { poster: urlFor({ assetId: id, ...poster }) } : {}),
        ...(v.width ? { width: v.width } : {}),
        ...(v.height ? { height: v.height } : {}),
      };
    },
    resolveFile: (id) => {
      const m = media.get(id);
      const f = m?.variants.find((x) => x.variant === "file");
      if (!m || !f) return null;
      return {
        href: urlFor({ assetId: id, ...f }),
        name: m.filename,
        ...(m.sizeBytes !== null ? { sizeBytes: m.sizeBytes } : {}),
        ...(m.mimeType ? { mimeType: m.mimeType } : {}),
      };
    },
    renderBlock: (type, data, key) => (
      <div key={key} className="not-prose my-8">
        {renderBlock(type, data, ctx)}
      </div>
    ),
    resolveReusableBlock: (id) => input.reusableBlocks?.get(id) ?? null,
    ...(input.resolveHref ? { resolveHref: input.resolveHref } : {}),
  };
}
