export type MediaKind = "image" | "video" | "document";

export type DetectedType =
  | { kind: "image"; mime: "image/png"; ext: "png" }
  | { kind: "image"; mime: "image/jpeg"; ext: "jpg" }
  | { kind: "image"; mime: "image/gif"; ext: "gif" }
  | { kind: "image"; mime: "image/webp"; ext: "webp" }
  | { kind: "image"; mime: "image/avif"; ext: "avif" }
  | { kind: "image"; mime: "image/svg+xml"; ext: "svg" }
  | { kind: "video"; mime: "video/mp4"; ext: "mp4" }
  | { kind: "video"; mime: "video/quicktime"; ext: "mov" }
  | { kind: "video"; mime: "video/webm"; ext: "webm" }
  | { kind: "document"; mime: "application/pdf"; ext: "pdf" };

/** ISO base media brands that identify ordinary MP4/M4V video (not HEIF/AVIF images). */
const MP4_BRANDS = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "M4VH", "M4VP", "dash", "MSNV", "f4v ", "mmp4"]);

const ascii = (b: Uint8Array, start: number, end: number): string => String.fromCharCode(...b.subarray(start, end));

/**
 * Identifies a file from its content, never from its name or declared type.
 * Returns null for anything not in the supported set.
 */
export function detectType(bytes: Uint8Array): DetectedType | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    ascii(bytes, 1, 4) === "PNG" &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { kind: "image", mime: "image/png", ext: "png" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) return { kind: "image", mime: "image/gif", ext: "gif" };
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return { kind: "image", mime: "image/webp", ext: "webp" };
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (brand === "avif" || brand === "avis") return { kind: "image", mime: "image/avif", ext: "avif" };
    if (brand === "qt  ") return { kind: "video", mime: "video/quicktime", ext: "mov" };
    if (MP4_BRANDS.has(brand)) return { kind: "video", mime: "video/mp4", ext: "mp4" };
    return null;
  }
  // Matroska/WebM: EBML header, then the DocType "webm" within the first bytes.
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return ascii(bytes, 0, Math.min(bytes.length, 64)).includes("webm") ? { kind: "video", mime: "video/webm", ext: "webm" } : null;
  }
  if (bytes.length >= 8 && ascii(bytes, 0, 5) === "%PDF-") return { kind: "document", mime: "application/pdf", ext: "pdf" };
  if (looksLikeSvg(bytes)) return { kind: "image", mime: "image/svg+xml", ext: "svg" };
  return null;
}

function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 4096)).replace(/^\uFEFF/, "");
  // Optional XML declaration, comments and doctype may precede the root element; HTML must not match.
  const withoutProlog = head.replace(/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*/i, "");
  return /^<svg[\s>]/i.test(withoutProlog);
}

const EXTENSION_TO_MIME: Record<string, DetectedType["mime"]> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  pdf: "application/pdf",
};

export function kindForMime(mime: string): MediaKind | null {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf") return "document";
  return null;
}

export function mimeForExtension(filename: string): DetectedType["mime"] | null {
  const ext = filename.split(".").pop()?.toLowerCase();
  return ext ? (EXTENSION_TO_MIME[ext] ?? null) : null;
}

/** Strips path parts and control characters and bounds the length. Used for stored filenames. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/^\.+/, "")
    .trim();
  const limited = cleaned.length > 120 ? cleaned.slice(-120) : cleaned;
  return limited === "" ? "file" : limited;
}
