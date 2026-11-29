import { createHmac, timingSafeEqual } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assertSafeKey, QUARANTINE_PREFIX } from "../object-key.ts";
import { err, ok, type Result } from "../result.ts";
import type {
  ObjectInfo,
  ObjectStorage,
  PutOptions,
  StoredObject,
  UploadTarget,
  UploadTargetRequest,
} from "../ports/storage.ts";

export interface LocalFsStorageOptions {
  rootDir: string;
  /** Public origin of the app that exposes the upload endpoint, e.g. http://localhost:3000 */
  publicBaseUrl: string;
  /** HMAC secret for upload tokens. At least 32 characters. */
  signingSecret: string;
  /** Direct uploads are accepted only under this prefix. */
  uploadPrefix?: string;
  now?: () => Date;
}

export interface UploadParams {
  key: string;
  contentType: string;
  sizeBytes: number;
  /** Expiry, seconds since epoch. */
  exp: number;
  sig: string;
}

export type UploadRejection = "bad_signature" | "expired" | "size_mismatch" | "content_type_mismatch" | "forbidden_prefix" | "invalid_key";

/**
 * Filesystem-backed ObjectStorage for tests and the zero-dependency fallback.
 * The default dev environment uses an S3-compatible server (S3 adapter); this adapter has the same observable behavior.
 */
export class LocalFsStorage implements ObjectStorage {
  readonly #objects: string;
  readonly #meta: string;
  readonly #opts: Required<Omit<LocalFsStorageOptions, "rootDir">> & { rootDir: string };

  constructor(options: LocalFsStorageOptions) {
    if (options.signingSecret.length < 32) throw new Error("signingSecret must be at least 32 characters");
    this.#opts = {
      uploadPrefix: QUARANTINE_PREFIX,
      now: () => new Date(),
      ...options,
    };
    this.#objects = join(options.rootDir, "objects");
    this.#meta = join(options.rootDir, "meta");
  }

  async put(key: string, body: Uint8Array, options: PutOptions = {}): Promise<void> {
    assertSafeKey(key);
    const file = join(this.#objects, key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    const metaFile = join(this.#meta, `${key}.json`);
    await mkdir(dirname(metaFile), { recursive: true });
    await writeFile(metaFile, JSON.stringify({ contentType: options.contentType ?? null }));
  }

  async head(key: string): Promise<ObjectInfo | null> {
    assertSafeKey(key);
    try {
      const s = await stat(join(this.#objects, key));
      if (!s.isFile()) return null;
      const contentType = await this.#contentType(key);
      return { key, size: s.size, lastModified: s.mtime, ...(contentType !== undefined ? { contentType } : {}) };
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
  }

  async get(key: string): Promise<StoredObject | null> {
    const info = await this.head(key);
    if (!info) return null;
    try {
      return { ...info, body: new Uint8Array(await readFile(join(this.#objects, key))) };
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await rm(join(this.#objects, key), { force: true });
    await rm(join(this.#meta, `${key}.json`), { force: true });
  }

  async copy(fromKey: string, toKey: string): Promise<void> {
    assertSafeKey(fromKey);
    assertSafeKey(toKey);
    const src = join(this.#objects, fromKey);
    const dst = join(this.#objects, toKey);
    await mkdir(dirname(dst), { recursive: true });
    try {
      await copyFile(src, dst);
    } catch (e) {
      if (isNotFound(e)) throw new Error(`Source object not found: ${fromKey}`);
      throw e;
    }
    const contentType = await this.#contentType(fromKey);
    const metaFile = join(this.#meta, `${toKey}.json`);
    await mkdir(dirname(metaFile), { recursive: true });
    await writeFile(metaFile, JSON.stringify({ contentType: contentType ?? null }));
  }

  async list(prefix: string): Promise<ObjectInfo[]> {
    // A prefix may end with "/" (assertSafeKey rejects empty segments), so validate the trimmed form.
    if (prefix !== "") assertSafeKey(prefix.replace(/\/+$/, "") || "\0");
    const out: ObjectInfo[] = [];
    const walk = async (rel: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(join(this.#objects, rel), { withFileTypes: true });
      } catch (e) {
        if (isNotFound(e)) return;
        throw e;
      }
      for (const entry of entries) {
        const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
        if (entry.isDirectory()) await walk(childRel);
        else if (childRel.startsWith(prefix)) {
          const info = await this.head(childRel);
          if (info) out.push(info);
        }
      }
    };
    await walk("");
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }

  async createUploadTarget(request: UploadTargetRequest): Promise<UploadTarget> {
    assertSafeKey(request.key);
    if (!request.key.startsWith(this.#opts.uploadPrefix)) throw new Error(`Uploads are only allowed under ${this.#opts.uploadPrefix}`);
    if (!Number.isInteger(request.sizeBytes) || request.sizeBytes <= 0) throw new Error("sizeBytes must be a positive integer");
    const expiresAt = new Date(this.#opts.now().getTime() + request.expiresInSeconds * 1000);
    const exp = Math.floor(expiresAt.getTime() / 1000);
    const params: UploadParams = {
      key: request.key,
      contentType: request.contentType,
      sizeBytes: request.sizeBytes,
      exp,
      sig: "",
    };
    params.sig = this.#sign(params);
    const query = new URLSearchParams({
      key: params.key,
      ct: params.contentType,
      size: String(params.sizeBytes),
      exp: String(params.exp),
      sig: params.sig,
    });
    return {
      url: `${this.#opts.publicBaseUrl.replace(/\/$/, "")}/api/storage/upload?${query.toString()}`,
      method: "PUT",
      headers: { "Content-Type": request.contentType },
      expiresAt,
    };
  }

  /**
   * Called by the app's upload endpoint. Validates the signed parameters and the actual request,
   * then stores the body. Never trusts the key, size or content type supplied by the client alone.
   */
  async acceptUpload(params: UploadParams, body: Uint8Array, requestContentType: string): Promise<Result<ObjectInfo, UploadRejection>> {
    try {
      assertSafeKey(params.key);
    } catch {
      return err("invalid_key", "Invalid key");
    }
    if (!this.#verify(params)) return err("bad_signature", "Invalid upload signature");
    if (params.exp * 1000 <= this.#opts.now().getTime()) return err("expired", "Upload URL expired");
    if (!params.key.startsWith(this.#opts.uploadPrefix)) return err("forbidden_prefix", "Key not allowed");
    if (body.byteLength !== params.sizeBytes) return err("size_mismatch", "Body size differs from the signed size");
    if (requestContentType.split(";")[0]?.trim().toLowerCase() !== params.contentType.toLowerCase()) {
      return err("content_type_mismatch", "Content-Type does not match the signed value");
    }
    await this.put(params.key, body, { contentType: params.contentType });
    const info = await this.head(params.key);
    if (!info) throw new Error("Upload vanished after write");
    return ok(info);
  }

  #sign(p: Pick<UploadParams, "key" | "contentType" | "sizeBytes" | "exp">): string {
    return createHmac("sha256", this.#opts.signingSecret)
      .update(`${p.key}\n${p.contentType}\n${p.sizeBytes}\n${p.exp}`)
      .digest("hex");
  }

  #verify(p: UploadParams): boolean {
    const expected = Buffer.from(this.#sign(p), "hex");
    let given: Buffer;
    try {
      given = Buffer.from(p.sig, "hex");
    } catch {
      return false;
    }
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  async #contentType(key: string): Promise<string | undefined> {
    try {
      const raw = JSON.parse(await readFile(join(this.#meta, `${key}.json`), "utf8")) as { contentType: string | null };
      return raw.contentType ?? undefined;
    } catch (e) {
      if (isNotFound(e)) return undefined;
      throw e;
    }
  }
}

function isNotFound(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e.code === "ENOENT" || e.code === "ENOTDIR");
}
