/** Browser-side upload flow: create a session, PUT to storage (with progress), tell the server, wait for processing. */

export type UploadKind = "image" | "video" | "document";

const EXT_TO_MIME: Record<string, string> = {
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

export const ACCEPTED_TYPES: Record<UploadKind, string> = {
  image: ".png,.jpg,.jpeg,.gif,.webp,.avif,.svg",
  video: ".mp4,.m4v,.mov,.webm",
  document: ".pdf",
};

export const ACCEPTED_IMAGE_TYPES = ACCEPTED_TYPES.image;

/** `accept` attribute for a set of kinds. */
export const acceptFor = (kinds: readonly UploadKind[]): string => kinds.map((k) => ACCEPTED_TYPES[k]).join(",");

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadError";
  }
}

export type UploadPhase = "uploading" | "processing";

export function mimeFor(file: File): string {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] ?? file.type;
}

/** Kind of a file judged by its extension (the server re-checks the content). Null when unsupported. */
export function kindFor(file: File): UploadKind | null {
  const mime = EXT_TO_MIME[file.name.split(".").pop()?.toLowerCase() ?? ""];
  if (!mime) return null;
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  return "document";
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new UploadError(body.error ?? `Request failed (${res.status})`);
  return body;
}

/** PUT with upload progress (fetch cannot report request-body progress). */
function putWithProgress(
  target: { url: string; method: string; headers: Record<string, string> },
  file: File,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, target.url);
    for (const [k, v] of Object.entries(target.headers)) {
      if (k.toLowerCase() !== "content-length") xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadError(`Upload to storage failed (${xhr.status})`)));
    xhr.onerror = () => reject(new UploadError("Upload to storage failed. Check your connection and try again."));
    xhr.onabort = () => reject(new UploadError("Upload cancelled"));
    if (signal) {
      if (signal.aborted) return reject(new UploadError("Upload cancelled"));
      signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(file);
  });
}

export interface UploadOptions {
  onPhase?: (p: UploadPhase) => void;
  /** Upload progress, 0..1 (only during the "uploading" phase). */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/**
 * Uploads an image, video or PDF and resolves with the new asset id once the server has validated, scanned and
 * processed it. Video transcoding can take minutes; when it exceeds the wait the error says it will appear later.
 */
export async function uploadMedia(siteId: string, file: File, options: UploadOptions = {}): Promise<{ assetId: string }> {
  const { onPhase, onProgress, signal } = options;
  onPhase?.("uploading");
  const session = await json<{ uploadId: string; target: { url: string; method: string; headers: Record<string, string> } }>(
    await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId, filename: file.name, mimeType: mimeFor(file), sizeBytes: file.size }),
      ...(signal ? { signal } : {}),
    }),
  );
  await putWithProgress(session.target, file, onProgress, signal);
  onProgress?.(1);
  await json(await fetch(`/api/uploads/${session.uploadId}/complete`, { method: "POST", ...(signal ? { signal } : {}) }));

  onPhase?.("processing");
  const deadline = Date.now() + (kindFor(file) === "video" ? 15 : 3) * 60_000;
  let delay = 700;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new UploadError("Upload cancelled");
    const s = await json<{ status: string; assetId: string | null; rejectionReason: string | null }>(
      await fetch(`/api/uploads/${session.uploadId}`, signal ? { signal } : {}),
    );
    if (s.status === "READY" && s.assetId) return { assetId: s.assetId };
    if (s.status === "REJECTED") throw new UploadError(s.rejectionReason ? `File rejected: ${s.rejectionReason}` : "File rejected");
    if (s.status === "FAILED") throw new UploadError("Processing failed. Try again.");
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.25, 4000);
  }
  throw new UploadError("Processing is taking longer than expected. It will appear in your media library when ready.");
}

/** Backwards-compatible image upload (same flow as uploadMedia). */
export function uploadImage(siteId: string, file: File, onPhase: (p: UploadPhase) => void, signal?: AbortSignal): Promise<{ assetId: string }> {
  return uploadMedia(siteId, file, { onPhase, ...(signal ? { signal } : {}) });
}
