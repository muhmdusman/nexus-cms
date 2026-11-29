import { randomUUID } from "node:crypto";
import type { MediaRepository, ReadyInput, UploadRecord, VariantRecord } from "./repository.ts";

export interface MemoryAsset {
  id: string;
  uploadId: string;
  status: "PROCESSING" | "READY" | "REJECTED" | "FAILED";
  reason?: string;
  ready?: Omit<ReadyInput, "variants">;
  variants: VariantRecord[];
}

/** In-memory MediaRepository for tests. Mirrors the contract of the Postgres implementation. */
export class MemoryMediaRepository implements MediaRepository {
  readonly uploads = new Map<string, UploadRecord>();
  readonly assets = new Map<string, MemoryAsset>();

  addUpload(upload: UploadRecord): void {
    this.uploads.set(upload.id, upload);
  }

  assetForUpload(uploadId: string): MemoryAsset | undefined {
    return [...this.assets.values()].find((a) => a.uploadId === uploadId);
  }

  async getUpload(uploadId: string): Promise<UploadRecord | null> {
    return this.uploads.get(uploadId) ?? null;
  }

  async ensureAsset(upload: UploadRecord): Promise<{ assetId: string; status: string }> {
    const existing = this.assetForUpload(upload.id);
    if (existing) return { assetId: existing.id, status: existing.status };
    const asset: MemoryAsset = { id: randomUUID(), uploadId: upload.id, status: "PROCESSING", variants: [] };
    this.assets.set(asset.id, asset);
    return { assetId: asset.id, status: asset.status };
  }

  async markProcessing(uploadId: string): Promise<void> {
    const u = this.uploads.get(uploadId);
    if (u) u.status = "PROCESSING";
  }

  async markReady(input: ReadyInput): Promise<void> {
    const asset = this.assets.get(input.assetId);
    if (!asset) throw new Error("unknown asset");
    const { variants, ...rest } = input;
    asset.variants = [...variants];
    asset.ready = rest;
    asset.status = "READY";
    const u = this.uploads.get(input.uploadId);
    if (u) u.status = "READY";
  }

  async markRejected(assetId: string, uploadId: string, reason: string): Promise<void> {
    const asset = this.assets.get(assetId);
    if (asset) Object.assign(asset, { status: "REJECTED", reason });
    const u = this.uploads.get(uploadId);
    if (u) u.status = "REJECTED";
  }

  async markFailed(assetId: string, uploadId: string, reason: string): Promise<void> {
    const asset = this.assets.get(assetId);
    if (asset) Object.assign(asset, { status: "FAILED", reason });
    const u = this.uploads.get(uploadId);
    if (u) u.status = "FAILED";
  }
}
