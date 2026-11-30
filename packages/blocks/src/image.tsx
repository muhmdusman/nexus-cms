import type { BlockImage, BlockRenderContext } from "./types.ts";
import { isAssetId } from "./schema.ts";
import { cn, s } from "./styles.ts";

export function resolve(ctx: BlockRenderContext, assetId: string | null | undefined): BlockImage | null {
  if (!isAssetId(assetId)) return null;
  try {
    const img = ctx.resolveImage(assetId);
    return img && typeof img.src === "string" && img.src.length > 0 ? img : null;
  } catch {
    return null;
  }
}

export interface ImgProps {
  image: BlockImage;
  /** Alt from block data; falls back to the asset's alt, then "" (decorative). */
  alt?: string | null | undefined;
  className?: string;
  loading?: "lazy" | "eager";
}

export function Img({ image, alt, className, loading = "lazy" }: ImgProps) {
  return (
    <img
      src={image.src}
      alt={alt && alt.length > 0 ? alt : (image.alt ?? "")}
      {...(image.width !== undefined ? { width: image.width } : {})}
      {...(image.height !== undefined ? { height: image.height } : {})}
      {...(image.srcSet !== undefined ? { srcSet: image.srcSet } : {})}
      {...(image.sizes !== undefined ? { sizes: image.sizes } : {})}
      loading={loading}
      decoding="async"
      className={cn(s.img, className)}
    />
  );
}
