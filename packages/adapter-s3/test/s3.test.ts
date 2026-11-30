import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { storageContract } from "@nexus-cms/core/testing";
import { S3ObjectStorage } from "../src/index.ts";

const endpoint = process.env.S3_ENDPOINT;

if (!endpoint) {
  if (process.env.NEXUS_REQUIRE_S3 === "1") throw new Error("S3_ENDPOINT is required (NEXUS_REQUIRE_S3=1)");
  describe("s3 adapter", () => it("skipped: set S3_ENDPOINT to run", { skip: true }, () => {}));
} else {
  const region = process.env.S3_REGION ?? "us-east-1";
  const credentials = {
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "nexusdev",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "nexusdev-secret-key",
  };
  const admin = new S3Client({
    region,
    endpoint,
    credentials,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

  async function withTempBucket<T>(fn: (storage: S3ObjectStorage, bucket: string) => Promise<T>): Promise<T> {
    const bucket = `nexus-test-${randomBytes(6).toString("hex")}`;
    await admin.send(new CreateBucketCommand({ Bucket: bucket }));
    try {
      return await fn(new S3ObjectStorage({ bucket, region, endpoint, forcePathStyle: true, credentials }), bucket);
    } finally {
      const listed = await admin.send(new ListObjectsV2Command({ Bucket: bucket }));
      for (const o of listed.Contents ?? []) await admin.send(new DeleteObjectCommand({ Bucket: bucket, Key: o.Key! }));
      await admin.send(new DeleteBucketCommand({ Bucket: bucket })).catch(() => {});
    }
  }

  storageContract("s3 (SeaweedFS)", async () => {
    const bucket = `nexus-test-${randomBytes(6).toString("hex")}`;
    await admin.send(new CreateBucketCommand({ Bucket: bucket }));
    return {
      storage: new S3ObjectStorage({ bucket, region, endpoint, forcePathStyle: true, credentials }),
      cleanup: async () => {
        const listed = await admin.send(new ListObjectsV2Command({ Bucket: bucket }));
        for (const o of listed.Contents ?? []) await admin.send(new DeleteObjectCommand({ Bucket: bucket, Key: o.Key! }));
        await admin.send(new DeleteBucketCommand({ Bucket: bucket })).catch(() => {});
      },
    };
  });

  describe("S3ObjectStorage presigned uploads (what a browser does)", () => {
    const put = (url: string, body: Uint8Array, contentType: string) => fetch(url, { method: "PUT", headers: { "Content-Type": contentType }, body });

    it("accepts the exact signed size and type, and the object lands in the bucket", () =>
      withTempBucket(async (storage) => {
        const body = randomBytes(2048);
        const t = await storage.createUploadTarget({ key: "quarantine/o/u/a.bin", contentType: "image/png", sizeBytes: body.length, expiresInSeconds: 60 });
        assert.equal(t.method, "PUT");
        const res = await put(t.url, body, "image/png");
        assert.equal(res.status, 200, await res.text());
        const stored = await storage.get("quarantine/o/u/a.bin");
        assert.ok(stored);
        assert.deepEqual(Buffer.from(stored.body), body);
        assert.equal(stored.contentType, "image/png");
      }));

    it("rejects a body whose size differs from the signed size", () =>
      withTempBucket(async (storage) => {
        const t = await storage.createUploadTarget({ key: "quarantine/o/u/big.bin", contentType: "image/png", sizeBytes: 100, expiresInSeconds: 60 });
        const res = await put(t.url, randomBytes(5000), "image/png");
        assert.ok(res.status >= 400, `oversized upload was accepted with HTTP ${res.status}`);
        assert.equal(await storage.head("quarantine/o/u/big.bin"), null);
      }));

    it("rejects a different content type", () =>
      withTempBucket(async (storage) => {
        const t = await storage.createUploadTarget({ key: "quarantine/o/u/x.bin", contentType: "image/png", sizeBytes: 10, expiresInSeconds: 60 });
        const res = await put(t.url, randomBytes(10), "text/html");
        assert.ok(res.status >= 400, `wrong content type was accepted with HTTP ${res.status}`);
        assert.equal(await storage.head("quarantine/o/u/x.bin"), null);
      }));

    it("rejects a tampered key", () =>
      withTempBucket(async (storage) => {
        const t = await storage.createUploadTarget({ key: "quarantine/o/u/a.bin", contentType: "image/png", sizeBytes: 10, expiresInSeconds: 60 });
        const tampered = t.url.replace("quarantine/o/u/a.bin", "quarantine/o/u/evil.bin");
        const res = await put(tampered, randomBytes(10), "image/png");
        assert.ok(res.status >= 400, `tampered key was accepted with HTTP ${res.status}`);
        assert.equal(await storage.head("quarantine/o/u/evil.bin"), null);
      }));

    it("rejects an expired URL", () =>
      withTempBucket(async (storage) => {
        const t = await storage.createUploadTarget({ key: "quarantine/o/u/a.bin", contentType: "image/png", sizeBytes: 10, expiresInSeconds: 1 });
        await new Promise((r) => setTimeout(r, 2500));
        const res = await put(t.url, randomBytes(10), "image/png");
        assert.ok(res.status >= 400, `expired URL was accepted with HTTP ${res.status}`);
      }));

    it("stores and returns objects larger than the metadata-inline size (real volume writes)", () =>
      withTempBucket(async (storage) => {
        for (const size of [64 * 1024, 3 * 1024 * 1024]) {
          const body = randomBytes(size);
          await storage.put(`processed/big/${size}.bin`, body, { contentType: "application/octet-stream" });
          const got = await storage.get(`processed/big/${size}.bin`);
          assert.equal(got?.size, size);
          assert.ok(Buffer.from(got!.body).equals(body), `content of ${size} byte object`);
        }
      }));

    it("keys with spaces and unicode round-trip", () =>
      withTempBucket(async (storage) => {
        const key = "processed/o/s/m/original/my photo ü.png";
        await storage.put(key, new Uint8Array([1, 2, 3]), { contentType: "image/png" });
        assert.deepEqual([...(await storage.get(key))!.body], [1, 2, 3]);
        await storage.copy(key, "processed/o/s/m/copy/my photo ü.png");
        assert.ok(await storage.head("processed/o/s/m/copy/my photo ü.png"));
      }));
  });
}
