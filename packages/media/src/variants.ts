import sharp from "sharp";

export type VariantName = "thumbnail" | "small" | "medium" | "large";
export type OutputFormat = "webp" | "avif";

export interface VariantSpec {
  name: VariantName;
  width: number;
  height?: number;
  fit: "cover" | "inside";
}

export const DEFAULT_VARIANTS: readonly VariantSpec[] = [
  { name: "thumbnail", width: 160, height: 160, fit: "cover" },
  { name: "small", width: 480, fit: "inside" },
  { name: "medium", width: 960, fit: "inside" },
  { name: "large", width: 1920, fit: "inside" },
];

export interface ImageFacts {
  width: number;
  height: number;
  hasAlpha: boolean;
}

export interface GeneratedVariant {
  variant: VariantName;
  format: OutputFormat;
  width: number;
  height: number;
  bytes: Uint8Array;
}

export class UnreadableImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnreadableImageError";
  }
}

/** Reads dimensions from the header only (no full decode), so oversized images are refused cheaply. */
export async function readImageFacts(bytes: Uint8Array, limitInputPixels: number): Promise<ImageFacts> {
  try {
    const meta = await sharp(bytes, { limitInputPixels, failOn: "error" }).metadata();
    const width = meta.width;
    // For multi-page inputs (animated GIF/WebP) height is reported per page.
    const height = meta.pageHeight ?? meta.height;
    if (!width || !height) throw new UnreadableImageError("image has no readable dimensions");
    return { width, height, hasAlpha: meta.hasAlpha ?? false };
  } catch (e) {
    if (e instanceof UnreadableImageError) throw e;
    throw new UnreadableImageError(`image cannot be read: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Generates resized variants. Metadata (EXIF, GPS, ICC) is stripped by default, orientation is applied,
 * transparency is preserved by WebP and AVIF, and only the first frame of animations is used.
 */
export async function generateVariants(
  bytes: Uint8Array,
  options: { limitInputPixels: number; specs?: readonly VariantSpec[]; formats?: readonly OutputFormat[]; svgDensity?: number },
): Promise<GeneratedVariant[]> {
  const specs = options.specs ?? DEFAULT_VARIANTS;
  const formats = options.formats ?? (["webp", "avif"] as const);
  const out: GeneratedVariant[] = [];
  const input = {
    limitInputPixels: options.limitInputPixels,
    failOn: "error" as const,
    ...(options.svgDensity ? { density: options.svgDensity } : {}),
  };
  try {
    // Dimensions after EXIF orientation is applied (orientations 5-8 swap width and height).
    const meta = await sharp(bytes, input).metadata();
    const swap = (meta.orientation ?? 1) >= 5;
    const srcW = (swap ? (meta.pageHeight ?? meta.height) : meta.width) ?? 0;
    const srcH = (swap ? meta.width : (meta.pageHeight ?? meta.height)) ?? 0;
    for (const spec of specs) {
      for (const format of formats) {
        // "cover" produces a centered square crop, never larger than the source. (Sharp's
        // withoutEnlargement skips the whole resize when either side is too small, so size it explicitly.)
        const resize =
          spec.fit === "cover"
            ? { width: Math.min(spec.width, srcW, srcH), height: Math.min(spec.height ?? spec.width, srcW, srcH), fit: "cover" as const }
            : { width: spec.width, fit: "inside" as const, withoutEnlargement: true };
        const pipeline = sharp(bytes, input).rotate().resize(resize);
        const { data, info } = await (format === "webp" ? pipeline.webp({ quality: 80 }) : pipeline.avif({ quality: 50, effort: 2 })).toBuffer({
          resolveWithObject: true,
        });
        out.push({ variant: spec.name, format, width: info.width, height: info.height, bytes: new Uint8Array(data) });
      }
    }
  } catch (e) {
    throw new UnreadableImageError(`image cannot be processed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return out;
}
