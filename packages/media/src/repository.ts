export interface UploadRecord {
  id: string;
  organizationId: string;
  siteId: string;
  createdBy: string;
  quarantineKey: string;
  declaredFilename: string;
  declaredMime: string;
  declaredSize: number;
  status: string;
}

export interface VariantRecord {
  variant: string;
  format: string;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  storageKey: string;
  checksumSha256: string;
}

export interface ReadyInput {
  assetId: string;
  uploadId: string;
  kind: "image" | "video" | "document";
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  checksumSha256: string;
  metadata: Record<string, unknown>;
  variants: VariantRecord[];
}

/**
 * Persistence for the media pipeline. Implementations must make `markReady` atomic: variants and the
 * READY status become visible together or not at all.
 */
export interface MediaRepository {
  getUpload(uploadId: string): Promise<UploadRecord | null>;
  /** Idempotent. Returns the existing asset for this upload, or creates one in PROCESSING state. */
  ensureAsset(upload: UploadRecord): Promise<{ assetId: string; status: string }>;
  markProcessing(uploadId: string, assetId: string): Promise<void>;
  /** Replaces any existing variants of the asset and sets asset and upload to READY, atomically. */
  markReady(input: ReadyInput): Promise<void>;
  markRejected(assetId: string, uploadId: string, reason: string): Promise<void>;
  markFailed(assetId: string, uploadId: string, reason: string): Promise<void>;
}
