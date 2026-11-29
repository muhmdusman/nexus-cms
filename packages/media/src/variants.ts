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
  try {
    for (const spec of specs) {
      for (const format of formats) {
        const pipeline = sharp(bytes, {
          limitInputPixels: options.limitInputPixels,
          failOn: "error",
          ...(options.svgDensity ? { density: options.svgDensity } : {}),
        })
          .rotate()
          .resize({ width: spec.width, ...(spec.height ? { height: spec.height } : {}), fit: spec.fit, withoutEnlargement: true });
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
