import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  assertSafeKey,
  type ObjectInfo,
  type ObjectStorage,
  type PutOptions,
  type StoredObject,
  type UploadTarget,
  type UploadTargetRequest,
} from "@nexus-cms/core";

/** An S3 call failed. The message names the operation, bucket and key, because the server's own message is often generic. */
export class StorageError extends Error {
  readonly operation: string;
  readonly httpStatus: number | undefined;
  constructor(operation: string, bucket: string, key: string, cause: unknown) {
    const c = cause as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } } | null;
    const status = c?.$metadata?.httpStatusCode;
    super(`S3 ${operation} failed for ${bucket}/${key}: ${c?.name ?? "Error"}: ${c?.message ?? String(cause)}${status ? ` (HTTP ${status})` : ""}`, { cause });
    this.name = "StorageError";
    this.operation = operation;
    this.httpStatus = status;
  }
}

export interface S3StorageOptions {
  bucket: string;
  region: string;
  /** Empty for AWS S3. Set for SeaweedFS, Cloudflare R2 (`https://<account>.r2.cloudflarestorage.com`), etc. */
  endpoint?: string | undefined;
  /**
   * Origin that browsers use to reach the storage server, when it differs from `endpoint`
   * (e.g. the app reaches `http://s3:8333` inside Docker but browsers use `http://localhost:8333`).
   * Used only to sign upload targets.
   */
  publicEndpoint?: string | undefined;
  forcePathStyle?: boolean | undefined;
  credentials: { accessKeyId: string; secretAccessKey: string };
}

/**
 * ObjectStorage over the S3 API: AWS S3, Cloudflare R2, SeaweedFS and other S3-compatible servers.
 * One instance addresses one bucket. Keys are validated before every call.
 */
export class S3ObjectStorage implements ObjectStorage {
  readonly #bucket: string;
  readonly #client: S3Client;
  readonly #presignClient: S3Client;

  constructor(options: S3StorageOptions) {
    this.#bucket = options.bucket;
    const base = {
      region: options.region,
      credentials: options.credentials,
      forcePathStyle: options.forcePathStyle ?? false,
      // Newer SDKs add CRC checksums by default. Many S3-compatible servers do not implement them, and a
      // browser PUT to a presigned URL would not carry them, so only compute checksums when required.
      requestChecksumCalculation: "WHEN_REQUIRED" as const,
      responseChecksumValidation: "WHEN_REQUIRED" as const,
    };
    this.#client = new S3Client({ ...base, ...(options.endpoint ? { endpoint: options.endpoint } : {}) });
    const publicEndpoint = options.publicEndpoint ?? options.endpoint;
    this.#presignClient =
      publicEndpoint === options.endpoint ? this.#client : new S3Client({ ...base, ...(publicEndpoint ? { endpoint: publicEndpoint } : {}) });
  }

  async #run<T>(operation: string, key: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      throw new StorageError(operation, this.#bucket, key, e);
    }
  }

  async put(key: string, body: Uint8Array, options: PutOptions = {}): Promise<void> {
    assertSafeKey(key);
    await this.#run("PutObject", key, () =>
      this.#client.send(
        new PutObjectCommand({ Bucket: this.#bucket, Key: key, Body: body, ...(options.contentType ? { ContentType: options.contentType } : {}) }),
      ),
    );
  }

  async head(key: string): Promise<ObjectInfo | null> {
    assertSafeKey(key);
    try {
      const r = await this.#run("HeadObject", key, () => this.#client.send(new HeadObjectCommand({ Bucket: this.#bucket, Key: key })));
      return {
        key,
        size: r.ContentLength ?? 0,
        lastModified: r.LastModified ?? new Date(0),
        ...(r.ContentType ? { contentType: r.ContentType } : {}),
      };
    } catch (e) {
      if (isNotFound(e instanceof StorageError ? e.cause : e)) return null;
      throw e;
    }
  }

  async get(key: string): Promise<StoredObject | null> {
    assertSafeKey(key);
    try {
      const r = await this.#run("GetObject", key, () => this.#client.send(new GetObjectCommand({ Bucket: this.#bucket, Key: key })));
      const body = r.Body ? await this.#run("GetObject(body)", key, () => r.Body!.transformToByteArray()) : new Uint8Array();
      return {
        key,
        size: body.byteLength,
        lastModified: r.LastModified ?? new Date(0),
        body,
        ...(r.ContentType ? { contentType: r.ContentType } : {}),
      };
    } catch (e) {
      if (isNotFound(e instanceof StorageError ? e.cause : e)) return null;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await this.#run("DeleteObject", key, () => this.#client.send(new DeleteObjectCommand({ Bucket: this.#bucket, Key: key })));
  }

  async copy(fromKey: string, toKey: string): Promise<void> {
    assertSafeKey(fromKey);
    assertSafeKey(toKey);
    const source = `${this.#bucket}/${fromKey.split("/").map(encodeURIComponent).join("/")}`;
    await this.#run("CopyObject", `${fromKey} -> ${toKey}`, () =>
      this.#client.send(new CopyObjectCommand({ Bucket: this.#bucket, Key: toKey, CopySource: source })),
    );
  }

  async list(prefix: string): Promise<ObjectInfo[]> {
    if (prefix !== "") assertSafeKey(prefix.replace(/\/+$/, "") || "\0");
    const out: ObjectInfo[] = [];
    let token: string | undefined;
    do {
      const r = await this.#run("ListObjectsV2", prefix, () =>
        this.#client.send(new ListObjectsV2Command({ Bucket: this.#bucket, Prefix: prefix, ...(token ? { ContinuationToken: token } : {}) })),
      );
      for (const o of r.Contents ?? []) {
        if (o.Key === undefined) continue;
        out.push({ key: o.Key, size: o.Size ?? 0, lastModified: o.LastModified ?? new Date(0) });
      }
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  /**
   * Presigned PUT with Content-Type and Content-Length signed. The server rejects a body whose size or
   * type differs from what was signed. Callers must still re-check size with `head()` after upload.
   */
  async createUploadTarget(request: UploadTargetRequest): Promise<UploadTarget> {
    assertSafeKey(request.key);
    if (!Number.isInteger(request.sizeBytes) || request.sizeBytes <= 0) throw new Error("sizeBytes must be a positive integer");
    const url = await getSignedUrl(
      this.#presignClient,
      new PutObjectCommand({
        Bucket: this.#bucket,
        Key: request.key,
        ContentType: request.contentType,
        ContentLength: request.sizeBytes,
      }),
      { expiresIn: request.expiresInSeconds, signableHeaders: new Set(["content-type", "content-length"]) },
    );
    return {
      url,
      method: "PUT",
      headers: { "Content-Type": request.contentType },
      expiresAt: new Date(Date.now() + request.expiresInSeconds * 1000),
    };
  }
}

function isNotFound(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
  return err.name === "NotFound" || err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404;
}
