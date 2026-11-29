import { createHash } from "node:crypto";
import { PermanentJobError, type JobHandler, type MalwareScanner, type ObjectStorage } from "@nexus-cms/core";
import { detectType, mimeForExtension, sanitizeFilename } from "./detect.ts";
import type { MediaRepository, UploadRecord, VariantRecord } from "./repository.ts";
import { findSvgProblem } from "./svg.ts";
import { generateVariants, readImageFacts, UnreadableImageError, type OutputFormat, type VariantSpec } from "./variants.ts";

export const MEDIA_PROCESS_JOB = "media.process";

export interface MediaPolicy {
  maxBytes: number;
  /** Decoded pixel limit (width x height). Protects against decompression bombs. */
  maxPixels: number;
  formats: readonly OutputFormat[];
  variants?: readonly VariantSpec[];
}

export const DEFAULT_POLICY: MediaPolicy = {
  maxBytes: 25 * 1024 * 1024,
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
  policy?: Partial<MediaPolicy>;
  log?: (event: { level: "info" | "warn" | "error"; msg: string; uploadId?: string }) => void;
}

export type ProcessOutcome =
  | { outcome: "ready"; assetId: string }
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
  if (info.size > policy.maxBytes) return reject(`file is larger than the ${policy.maxBytes} byte limit`);

  // 2. Identify by content, then require name and declared type to agree.
  const object = await deps.quarantine.get(upload.quarantineKey);
  if (!object) throw new Error(`uploaded object disappeared: ${upload.quarantineKey}`);
  const bytes = object.body;
  const detected = detectType(bytes);
  if (!detected) return reject("unsupported or unrecognized file type");
  if (mimeForExtension(upload.declaredFilename) !== detected.mime) return reject(`file extension does not match its content (${detected.mime})`);
  if (upload.declaredMime.toLowerCase() !== detected.mime) return reject(`declared type ${upload.declaredMime} does not match its content (${detected.mime})`);
  if (detected.mime === "image/svg+xml") {
    const problem = findSvgProblem(bytes);
    if (problem) return reject(`SVG ${problem}`);
  }

  // 3. Malware scan. Only an explicit clean verdict continues.
  const verdict = await deps.scanner.scan({ filename: upload.declaredFilename, bytes });
  if (verdict.status === "infected") return reject(`malware detected: ${verdict.signature}`);
  if (verdict.status === "error") throw new Error(`malware scanner unavailable (${deps.scanner.name}): ${verdict.reason}`);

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

  // 5. Store everything. Output keys are deterministic, so a retry overwrites instead of duplicating.
  const checksum = sha256(bytes);
  const filename = sanitizeFilename(upload.declaredFilename);
  const records: VariantRecord[] = [];
  const originalKey = processedKey(upload, assetId, "original", filename);
  await deps.processed.put(originalKey, bytes, { contentType: detected.mime });
  records.push({ variant: "original", format: detected.ext, width: facts.width, height: facts.height, sizeBytes: bytes.byteLength, storageKey: originalKey, checksumSha256: checksum });
  for (const v of generated) {
    const key = processedKey(upload, assetId, v.variant, `image.${v.format}`);
    await deps.processed.put(key, v.bytes, { contentType: `image/${v.format}` });
    records.push({ variant: v.variant, format: v.format, width: v.width, height: v.height, sizeBytes: v.bytes.byteLength, storageKey: key, checksumSha256: sha256(v.bytes) });
  }

  // 6. Only now does the asset become READY.
  await deps.repo.markReady({
    assetId,
    uploadId: upload.id,
    filename,
    mimeType: detected.mime,
    sizeBytes: bytes.byteLength,
    width: facts.width,
    height: facts.height,
    checksumSha256: checksum,
    metadata: { hasAlpha: facts.hasAlpha, scanner: deps.scanner.name },
    variants: records,
  });
  await deps.quarantine.delete(upload.quarantineKey).catch((e: unknown) => log({ level: "warn", msg: `quarantine cleanup failed: ${String(e)}`, uploadId }));
  log({ level: "info", msg: `asset ${assetId} ready with ${records.length} outputs`, uploadId });
  return { outcome: "ready", assetId };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Queue handler for `media.process`. On the last attempt a still-failing upload is marked FAILED. */
export function createMediaProcessHandler(deps: MediaDeps): JobHandler<{ uploadId: string }> {
  return async (job) => {
    const payload = job.payload as { uploadId?: unknown } | null;
    if (!payload || typeof payload.uploadId !== "string" || !UUID_RE.test(payload.uploadId)) {
      throw new PermanentJobError("media.process payload needs a uuid uploadId");
    }
    try {
      await processUpload(deps, payload.uploadId);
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
