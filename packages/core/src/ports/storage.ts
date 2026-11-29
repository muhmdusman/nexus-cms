export interface ObjectInfo {
  key: string;
  size: number;
  contentType?: string;
  lastModified: Date;
}

export interface StoredObject extends ObjectInfo {
  body: Uint8Array;
}

export interface PutOptions {
  contentType?: string;
}

export interface UploadTargetRequest {
  key: string;
  contentType: string;
  /**
   * Exact size of the upload, declared by the client and re-verified after upload.
   * Adapters must reject any body of a different size: S3 presigned PUT can sign an exact
   * Content-Length but cannot express a maximum.
   */
  sizeBytes: number;
  expiresInSeconds: number;
}

/** Where and how a browser uploads directly to storage. */
export interface UploadTarget {
  url: string;
  method: "PUT" | "POST";
  headers: Record<string, string>;
  /** Extra form fields when method is POST (S3 presigned POST). */
  fields?: Record<string, string>;
  expiresAt: Date;
}

/**
 * S3-compatible object storage port. Implementations: local filesystem (dev/tests),
 * S3-compatible (SeaweedFS default for local dev, AWS S3, Cloudflare R2) in separate adapter packages.
 * Bodies are Uint8Array: upload size limits keep objects bounded. Streaming for video is a later extension.
 */
export interface ObjectStorage {
  put(key: string, body: Uint8Array, options?: PutOptions): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  head(key: string): Promise<ObjectInfo | null>;
  /** Deleting a missing key succeeds. */
  delete(key: string): Promise<void>;
  copy(fromKey: string, toKey: string): Promise<void>;
  list(prefix: string): Promise<ObjectInfo[]>;
  createUploadTarget(request: UploadTargetRequest): Promise<UploadTarget>;
}
