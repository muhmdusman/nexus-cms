import type { PublicVariantInfo } from "@nexus-cms/content";
import type { ResolvedImage } from "@nexus-cms/editor";

type UrlFor = (storageKey: string) => string;

const byWidth = (a: PublicVariantInfo, b: PublicVariantInfo) => (a.width ?? 0) - (b.width ?? 0);

/**
 * Builds the renderer's image resolver from the public variants of each asset. Produces AVIF and WebP
 * `srcset`s so browsers pick the best format and size, plus width/height to prevent layout shift.
 */
export function makeImageResolver(variants: Map<string, PublicVariantInfo[]>, urlFor: UrlFor): (assetId: string) => ResolvedImage | null {
  return (assetId) => {
    const all = (variants.get(assetId) ?? []).filter((v) => v.variant !== "thumbnail" && v.variant !== "original");
    const webp = all.filter((v) => v.format === "webp").sort(byWidth);
    if (webp.length === 0) return null;
    const medium = webp.find((v) => v.variant === "medium") ?? webp[webp.length - 1]!;
    const sources: NonNullable<ResolvedImage["sources"]> = [];
    for (const [format, type] of [["avif", "image/avif"], ["webp", "image/webp"]] as const) {
      const set = all.filter((v) => v.format === format && v.width).sort(byWidth);
      if (set.length > 0) sources.push({ type, srcSet: set.map((v) => `${urlFor(v.storageKey)} ${v.width}w`).join(", "), sizes: "(min-width: 768px) 720px, 100vw" });
    }
    return { src: urlFor(medium.storageKey), ...(medium.width ? { width: medium.width } : {}), ...(medium.height ? { height: medium.height } : {}), sources };
  };
}

/** The largest WebP variant, for social sharing images. */
export function largestWebp(variants: PublicVariantInfo[] | undefined): PublicVariantInfo | null {
  const webp = (variants ?? []).filter((v) => v.format === "webp" && v.variant !== "thumbnail" && v.variant !== "original").sort(byWidth);
  return webp[webp.length - 1] ?? null;
}
