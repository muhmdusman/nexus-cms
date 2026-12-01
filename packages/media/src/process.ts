import { createHash } from "node:crypto";
import { PermanentJobError, type JobHandler, type MalwareScanner, type ObjectStorage } from "@nexus-cms/core";
import { detectType, mimeForExtension, sanitizeFilename } from "./detect.ts";
import type { MediaRepository, UploadRecord, VariantRecord } from "./repository.ts";
import { findSvgProblem } from "./svg.ts";
import { DEFAULT_VARIANTS, generateVariants, readImageFacts, UnreadableImageError, type OutputFormat, type VariantSpec } from "./variants.ts";
import { DisabledVideoProcessor, UnreadableVideoError, VideoUnsupportedError, type VideoProcessor } from "./video.ts";
import type { MediaKind } from "./detect.ts";

export const MEDIA_PROCESS_JOB = "media.process";

export interface MediaPolicy {
  /** Image size limit. */
  maxBytes: number;
  maxVideoBytes: number;
  maxDocumentBytes: number;
  maxVideoSeconds: number;
  /** Transcoded videos are scaled down to at most this height. */
  videoMaxHeight: number;
  /** Decoded pixel limit (width x height). Protects against decompression bombs. */
  maxPixels: number;
  formats: readonly OutputFormat[];
  variants?: readonly VariantSpec[];
}

export const DEFAULT_POLICY: MediaPolicy = {
  maxBytes: 25 * 1024 * 1024,
  maxVideoBytes: 200 * 1024 * 1024,
  maxDocumentBytes: 25 * 1024 * 1024,
  maxVideoSeconds: 15 * 60,
  videoMaxHeight: 1080,
  maxPixels: 100_000_000,
  formats: ["webp", "avif"],
};

export interface MediaDeps {
  /** Private, unscanned uploads. Never publicly readable. */
  quarantine: ObjectStorage;
  /** Private processed output. Only variant keys are ever delivered publicly. */
  processed: ObjectStorage;
  scanner: MalwareScanner;
  repo: MediaRepository;
  /** Defaults to a processor that rejects videos ("video processing is not enabled"). */
  video?: VideoProcessor;
  policy?: Partial<MediaPolicy>;
  log?: (event: { level: "info" | "warn" | "error"; msg: string; uploadId?: string }) => void;
}

export type ProcessOutcome =
  | { outcome: "ready"; assetId: string; kind: MediaKind }
  | { outcome: "already_done"; assetId: string; status: string }
  | { outcome: "rejected"; assetId: string; reason: string };

/** Storage key layout: processed/<org>/<site>/<asset>/<variant>/<file>. */
export function processedKey(upload: Pick<UploadRecord, "organizationId" | "siteId">, assetId: string, variant: string, file: string): string {
  return `processed/${upload.organizationId}/${upload.siteId}/${assetId}/${variant}/${file}`;
}

/**
 * Validates, scans, and processes one upload. Contract:
 *  - Anything that is not a clean verdict never reaches `processed/` and never becomes READY.
 *  - Files that can never succeed (wrong type, too large, malware, corrupt) are REJECTED and the job completes.
 *  - Infrastructure problems (scanner down, storage error) throw so the queue retries.
 *  - READY is set only after every output object is stored, in one repository transaction.
 *  - Re-running for the same upload is safe.
 */
export async function processUpload(deps: MediaDeps, uploadId: string): Promise<ProcessOutcome> {
  const policy: MediaPolicy = { ...DEFAULT_POLICY, ...deps.policy };
  const log = deps.log ?? (() => {});
  const upload = await deps.repo.getUpload(uploadId);
  if (!upload) throw new PermanentJobError(`upload ${uploadId} does not exist`);

  const { assetId, status } = await deps.repo.ensureAsset(upload);
  if (status === "READY" || status === "REJECTED") return { outcome: "already_done", assetId, status };
  await deps.repo.markProcessing(upload.id, assetId);

  const reject = async (reason: string): Promise<ProcessOutcome> => {
    await deps.repo.markRejected(assetId, upload.id, reason);
    await deps.quarantine.delete(upload.quarantineKey).catch((e: unknown) => log({ level: "warn", msg: `quarantine cleanup failed: ${String(e)}`, uploadId }));
    log({ level: "warn", msg: `upload rejected: ${reason}`, uploadId });
    return { outcome: "rejected", assetId, reason };
  };

  // 1. Cheap checks on metadata, before reading the object.
  const info = await deps.quarantine.head(upload.quarantineKey);
  if (!info) throw new Error(`uploaded object not found at ${upload.quarantineKey}`); // may still be arriving: retry
  if (info.size !== upload.declaredSize) return reject(`size ${info.size} does not match the declared size ${upload.declaredSize}`);
  const hardLimit = Math.max(policy.maxBytes, policy.maxVideoBytes, policy.maxDocumentBytes);
  if (info.size > hardLimit) return reject(`file is larger than the ${hardLimit} byte limit`);

  // 2. Identify by content, then require name and declared type to agree.
  const object = await deps.quarantine.get(upload.quarantineKey);
  if (!object) throw new Error(`uploaded object disappeared: ${upload.quarantineKey}`);
  const bytes = object.body;
  const detected = detectType(bytes);
  if (!detected) return reject("unsupported or unrecognized file type");
  if (mimeForExtension(upload.declaredFilename) !== detected.mime) return reject(`file extension does not match its content (${detected.mime})`);
  if (upload.declaredMime.toLowerCase() !== detected.mime) return reject(`declared type ${upload.declaredMime} does not match its content (${detected.mime})`);
  const limit = detected.kind === "video" ? policy.maxVideoBytes : detected.kind === "document" ? policy.maxDocumentBytes : policy.maxBytes;
  if (bytes.byteLength > limit) return reject(`${detected.kind} files may be at most ${limit} bytes`);
  if (detected.mime === "image/svg+xml") {
    const problem = findSvgProblem(bytes);
    if (problem) return reject(`SVG ${problem}`);
  }
  if (detected.kind === "document") {
    const problem = findPdfProblem(bytes);
    if (problem) return reject(`PDF ${problem}`);
  }

  // 3. Malware scan. Only an explicit clean verdict continues.
  const verdict = await deps.scanner.scan({ filename: upload.declaredFilename, bytes });
  if (verdict.status === "infected") return reject(`malware detected: ${verdict.signature}`);
  if (verdict.status === "error") throw new Error(`malware scanner unavailable (${deps.scanner.name}): ${verdict.reason}`);

  const checksum = sha256(bytes);
  const filename = sanitizeFilename(upload.declaredFilename);
  const records: VariantRecord[] = [];
  const store = async (
    variant: string,
    file: string,
    body: Uint8Array,
    contentType: string,
    width: number | null,
    height: number | null,
    format: string,
  ): Promise<void> => {
    // Output keys are deterministic, so a retry overwrites instead of duplicating.
    const key = processedKey(upload, assetId, variant, file);
    await deps.processed.put(key, body, { contentType });
    records.push({
      variant,
      format,
      width,
      height,
      sizeBytes: body.byteLength,
      storageKey: key,
      checksumSha256: variant === "original" ? checksum : sha256(body),
    });
  };
  let width: number | null = null;
  let height: number | null = null;
  let durationSeconds: number | null = null;
  const metadata: Record<string, unknown> = { scanner: deps.scanner.name };

  if (detected.kind === "image") {
    // 4. Decode and generate variants. A file that cannot be decoded is rejected, not retried.
    let facts;
    let generated;
    try {
      facts = await readImageFacts(bytes, policy.maxPixels);
      generated = await generateVariants(bytes, {
        limitInputPixels: policy.maxPixels,
        formats: policy.formats,
        ...(policy.variants ? { specs: policy.variants } : {}),
        ...(detected.mime === "image/svg+xml" ? { svgDensity: 144 } : {}),
      });
    } catch (e) {
      if (e instanceof UnreadableImageError) return reject(e.message);
      throw e;
    }
    width = facts.width;
    height = facts.height;
    metadata.hasAlpha = facts.hasAlpha;
    // 5. Store everything; the original stays private.
    await store("original", filename, bytes, detected.mime, width, height, detected.ext);
    for (const v of generated) await store(v.variant, `image.${v.format}`, v.bytes, `image/${v.format}`, v.width, v.height, v.format);
  } else if (detected.kind === "video") {
    const video = deps.video ?? new DisabledVideoProcessor();
    let out;
    try {
      const probe = await video.probe(bytes);
      if (probe.durationSeconds > policy.maxVideoSeconds) return reject(`videos may be at most ${policy.maxVideoSeconds} seconds long`);
      if (probe.width * probe.height > policy.maxPixels) return reject("the video frame size is too large");
      out = await video.transcode(bytes, { maxHeight: policy.videoMaxHeight });
      metadata.sourceCodec = probe.videoCodec;
      metadata.audio = probe.audioCodec !== null;
    } catch (e) {
      if (e instanceof VideoUnsupportedError || e instanceof UnreadableVideoError) return reject(e.message);
      throw e;
    }
    width = out.width;
    height = out.height;
    durationSeconds = out.durationSeconds;
    let posters;
    try {
      posters = await generateVariants(out.poster, { limitInputPixels: policy.maxPixels, formats: ["webp"], specs: DEFAULT_VARIANTS });
    } catch (e) {
      if (e instanceof UnreadableImageError) return reject("could not create a poster image");
      throw e;
    }
    await store("original", filename, bytes, detected.mime, null, null, detected.ext);
    await store("video", "video.mp4", out.mp4, "video/mp4", out.width, out.height, "mp4");
    for (const v of posters)
      await store(v.variant === "large" ? "poster" : v.variant, `image.${v.format}`, v.bytes, `image/${v.format}`, v.width, v.height, v.format);
  } else {
    // Documents are stored as uploaded: the private original and a deliverable copy. Nothing is rewritten.
    metadata.pages = countPdfPages(bytes);
    await store("original", filename, bytes, detected.mime, null, null, detected.ext);
    await store("file", filename, bytes, detected.mime, null, null, detected.ext);
  }

  // 6. Only now does the asset become READY.
  await deps.repo.markReady({
    assetId,
    uploadId: upload.id,
    kind: detected.kind,
    filename,
    mimeType: detected.mime,
    sizeBytes: bytes.byteLength,
    width,
    height,
    durationSeconds,
    checksumSha256: checksum,
    metadata,
    variants: records,
  });
  await deps.quarantine.delete(upload.quarantineKey).catch((e: unknown) => log({ level: "warn", msg: `quarantine cleanup failed: ${String(e)}`, uploadId }));
  log({ level: "info", msg: `asset ${assetId} ready with ${records.length} outputs`, uploadId });
  return { outcome: "ready", assetId, kind: detected.kind };
}

/**
 * Rejects PDFs carrying active content. Scripts and launch actions are written as plain dictionary keys in most
 * files; compressed object streams can hide them, so this complements the malware scanner rather than replacing it.
 */
export function findPdfProblem(bytes: Uint8Array): string | null {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  if (!text.slice(-2048).includes("%%EOF")) return "is truncated or corrupt (no end-of-file marker)";
  const checks: Array<[RegExp, string]> = [
    [/\/JavaScript\b|\/JS\s*[(<[]/, "contains JavaScript"],
    [/\/Launch\b/, "contains a launch action"],
    [/\/EmbeddedFiles?\b/, "contains embedded files"],
    [/\/RichMedia\b/, "contains rich media"],
    [/\/XFA\b/, "contains an XFA form"],
  ];
  for (const [re, reason] of checks) if (re.test(text)) return reason;
  return null;
}

function countPdfPages(bytes: Uint8Array): number | null {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  const n = (text.match(/\/Type\s*\/Page(?!s)\b/g) ?? []).length;
  return n > 0 ? n : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Queue handler for `media.process`. On the last attempt a still-failing upload is marked FAILED. */
export function createMediaProcessHandler(
  deps: MediaDeps,
  hooks: { onReady?: (info: { assetId: string; siteId: string; kind: MediaKind }) => Promise<void> } = {},
): JobHandler {
  return async (job) => {
    const payload = job.payload as { uploadId?: unknown } | null;
    if (!payload || typeof payload.uploadId !== "string" || !UUID_RE.test(payload.uploadId)) {
      throw new PermanentJobError("media.process payload needs a uuid uploadId");
    }
    try {
      const out = await processUpload(deps, payload.uploadId);
      if (out.outcome === "ready" && hooks.onReady) {
        const upload = await deps.repo.getUpload(payload.uploadId);
        if (upload) await hooks.onReady({ assetId: out.assetId, siteId: upload.siteId, kind: out.kind });
      }
    } catch (e) {
      if (job.attempt >= job.maxAttempts && !(e instanceof PermanentJobError)) {
        const upload = await deps.repo.getUpload(payload.uploadId);
        if (upload) {
          const { assetId } = await deps.repo.ensureAsset(upload);
          await deps.repo.markFailed(assetId, upload.id, e instanceof Error ? e.message : String(e));
        }
      }
      throw e;
    }
  };
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
