/** Browser-side upload flow: create a session, PUT to storage, tell the server, wait for processing. */

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
};

export const ACCEPTED_IMAGE_TYPES = ".png,.jpg,.jpeg,.gif,.webp,.avif,.svg";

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

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new UploadError(body.error ?? `Request failed (${res.status})`);
  return body;
}

/** Resolves with the new asset id once the server has validated, scanned and processed the file. */
export async function uploadImage(siteId: string, file: File, onPhase: (p: UploadPhase) => void, signal?: AbortSignal): Promise<{ assetId: string }> {
  onPhase("uploading");
  const session = await json<{ uploadId: string; target: { url: string; method: string; headers: Record<string, string> } }>(
    await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId, filename: file.name, mimeType: mimeFor(file), sizeBytes: file.size }),
      ...(signal ? { signal } : {}),
    }),
  );
  const put = await fetch(session.target.url, { method: session.target.method, headers: session.target.headers, body: file, ...(signal ? { signal } : {}) });
  if (!put.ok) throw new UploadError(`Upload to storage failed (${put.status})`);
  await json(await fetch(`/api/uploads/${session.uploadId}/complete`, { method: "POST", ...(signal ? { signal } : {}) }));

  onPhase("processing");
  const deadline = Date.now() + 3 * 60_000;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new UploadError("Upload cancelled");
    const s = await json<{ status: string; assetId: string | null; rejectionReason: string | null }>(await fetch(`/api/uploads/${session.uploadId}`, signal ? { signal } : {}));
    if (s.status === "READY" && s.assetId) return { assetId: s.assetId };
    if (s.status === "REJECTED") throw new UploadError(s.rejectionReason ? `File rejected: ${s.rejectionReason}` : "File rejected");
    if (s.status === "FAILED") throw new UploadError("Processing failed. Try again.");
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new UploadError("Processing is taking longer than expected. It will appear in your media library when ready.");
}
