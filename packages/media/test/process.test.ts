import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import sharp from "sharp";
import { LocalFsStorage, PermanentJobError, type MalwareScanner, type ObjectStorage, type ScanVerdict } from "@nexus-cms/core";
import { createMediaProcessHandler, MemoryMediaRepository, processUpload, type MediaDeps, type UploadRecord } from "../src/index.ts";

const SECRET = "t".repeat(40);
const enc = (s: string) => new TextEncoder().encode(s);

const scannerReturning = (verdict: ScanVerdict | (() => ScanVerdict)): MalwareScanner => ({
  name: "test",
  scan: async () => (typeof verdict === "function" ? verdict() : verdict),
});
const CLEAN: ScanVerdict = { status: "clean" };

describe("media pipeline", () => {
  let dirs: string[] = [];
  let quarantine: LocalFsStorage;
  let processed: LocalFsStorage;
  let repo: MemoryMediaRepository;

  beforeEach(async () => {
    const q = await mkdtemp(join(tmpdir(), "nexus-q-"));
    const p = await mkdtemp(join(tmpdir(), "nexus-p-"));
    dirs = [q, p];
    quarantine = new LocalFsStorage({ rootDir: q, publicBaseUrl: "http://x", signingSecret: SECRET });
    processed = new LocalFsStorage({ rootDir: p, publicBaseUrl: "http://x", signingSecret: SECRET });
    repo = new MemoryMediaRepository();
  });
  afterEach(async () => {
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
  });

  /** Puts a file in quarantine and registers its upload record, as the upload session would. */
  async function upload(bytes: Uint8Array, opts: { filename?: string; mime?: string; declaredSize?: number } = {}): Promise<UploadRecord> {
    const id = randomUUID();
    const filename = opts.filename ?? "photo.png";
    const rec: UploadRecord = {
      id,
      organizationId: randomUUID(),
      siteId: randomUUID(),
      createdBy: randomUUID(),
      quarantineKey: `quarantine/org/${id}/${filename}`,
      declaredFilename: filename,
      declaredMime: opts.mime ?? "image/png",
      declaredSize: opts.declaredSize ?? bytes.byteLength,
      status: "UPLOADED",
    };
    await quarantine.put(rec.quarantineKey, bytes, { contentType: rec.declaredMime });
    repo.addUpload(rec);
    return rec;
  }

  const deps = (over: Partial<MediaDeps> = {}): MediaDeps => ({ quarantine, processed, scanner: scannerReturning(CLEAN), repo, ...over });
  const png = (w = 200, h = 100, alpha = 1) =>
    sharp({ create: { width: w, height: h, channels: 4, background: { r: 200, g: 30, b: 30, alpha } } })
      .png()
      .toBuffer();
  const processedKeys = async () => (await processed.list("")).map((o) => o.key);

  it("turns a valid PNG into original + thumbnail/small/medium/large in WebP and AVIF, then READY", async () => {
    const rec = await upload(await png(), { filename: "My Photo.png" });
    const out = await processUpload(deps(), rec.id);
    assert.equal(out.outcome, "ready");
    const asset = repo.assetForUpload(rec.id)!;
    assert.equal(asset.status, "READY");
    assert.equal(asset.variants.length, 1 + 4 * 2);
    assert.equal(asset.ready?.width, 200);
    assert.equal(asset.ready?.height, 100);
    assert.match(asset.ready!.checksumSha256, /^[0-9a-f]{64}$/);
    for (const v of asset.variants) {
      assert.ok(v.storageKey.startsWith(`processed/${rec.organizationId}/${rec.siteId}/${asset.id}/${v.variant}/`), v.storageKey);
      assert.ok(await processed.head(v.storageKey), `stored: ${v.storageKey}`);
    }
    assert.ok(asset.variants.some((v) => v.variant === "original" && v.storageKey.endsWith("/original/My Photo.png")));
    assert.equal(await quarantine.head(rec.quarantineKey), null, "quarantine copy is removed after success");
  });

  it("never upscales; thumbnails are centered squares no larger than the source", async () => {
    const small = await upload(await png(200, 100));
    await processUpload(deps(), small.id);
    const sv = repo.assetForUpload(small.id)!.variants;
    const large = sv.find((x) => x.variant === "large" && x.format === "webp")!;
    assert.deepEqual([large.width, large.height], [200, 100], "large is not enlarged");
    const thumbSmall = sv.find((x) => x.variant === "thumbnail" && x.format === "webp")!;
    assert.deepEqual([thumbSmall.width, thumbSmall.height], [100, 100], "square, limited by the shorter side");

    const big = await upload(await png(800, 600));
    await processUpload(deps(), big.id);
    const bv = repo.assetForUpload(big.id)!.variants;
    const thumb = bv.find((x) => x.variant === "thumbnail" && x.format === "webp")!;
    assert.deepEqual([thumb.width, thumb.height], [160, 160]);
    const medium = bv.find((x) => x.variant === "medium" && x.format === "webp")!;
    assert.deepEqual([medium.width, medium.height], [800, 600], "medium (960) does not enlarge an 800px source");
    const smallV = bv.find((x) => x.variant === "small" && x.format === "webp")!;
    assert.deepEqual([smallV.width, smallV.height], [480, 360], "small keeps the aspect ratio");
  });

  it("preserves transparency in WebP and AVIF outputs", async () => {
    const rec = await upload(await png(64, 64, 0.5));
    await processUpload(deps(), rec.id);
    for (const format of ["webp", "avif"]) {
      const v = repo.assetForUpload(rec.id)!.variants.find((x) => x.variant === "small" && x.format === format)!;
      const bytes = (await processed.get(v.storageKey))!.body;
      assert.equal((await sharp(bytes).metadata()).hasAlpha, true, format);
    }
  });

  it("strips EXIF metadata and applies orientation", async () => {
    const jpeg = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#123456" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "secret-owner" } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    assert.ok((await sharp(jpeg).metadata()).exif, "fixture has EXIF");
    const rec = await upload(jpeg, { filename: "p.jpg", mime: "image/jpeg" });
    await processUpload(deps(), rec.id);
    const med = repo.assetForUpload(rec.id)!.variants.find((x) => x.variant === "large" && x.format === "webp")!;
    const out = (await processed.get(med.storageKey))!.body;
    const meta = await sharp(out).metadata();
    assert.equal(meta.exif, undefined, "no EXIF in derived image");
    assert.deepEqual([meta.width, meta.height], [100, 200], "rotated upright");
    assert.ok(!Buffer.from(out).includes(Buffer.from("secret-owner")));
  });

  it("rasterizes a safe SVG and keeps the SVG original private under original/", async () => {
    const svg = enc('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#0a0"/></svg>');
    const rec = await upload(svg, { filename: "logo.svg", mime: "image/svg+xml" });
    assert.equal((await processUpload(deps(), rec.id)).outcome, "ready");
    const variants = repo.assetForUpload(rec.id)!.variants;
    assert.ok(variants.filter((v) => v.variant !== "original").every((v) => v.format === "webp" || v.format === "avif"));
    assert.ok(variants.some((v) => v.variant === "original" && v.format === "svg"));
  });

  describe("rejections (file can never succeed: asset REJECTED, nothing processed, job completes)", () => {
    const expectRejected = async (rec: UploadRecord, d: MediaDeps, reasonRe: RegExp) => {
      const out = await processUpload(d, rec.id);
      assert.equal(out.outcome, "rejected");
      assert.match(out.outcome === "rejected" ? out.reason : "", reasonRe);
      assert.equal(repo.assetForUpload(rec.id)!.status, "REJECTED");
      assert.deepEqual(await processedKeys(), [], "nothing reaches processed/");
      assert.equal(await quarantine.head(rec.quarantineKey), null, "rejected file is removed from quarantine");
    };

    it("wrong magic bytes (HTML named .png)", async () => {
      const rec = await upload(enc("<html><script>alert(1)</script></html>"));
      await expectRejected(rec, deps(), /unsupported or unrecognized/);
    });

    it("an executable renamed to .png", async () => {
      const rec = await upload(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]));
      await expectRejected(rec, deps(), /unsupported or unrecognized/);
    });

    it("extension that disagrees with content (PNG saved as .jpg)", async () => {
      const rec = await upload(await png(), { filename: "x.jpg", mime: "image/jpeg" });
      await expectRejected(rec, deps(), /extension does not match/);
    });

    it("declared MIME that disagrees with content", async () => {
      const rec = await upload(await png(), { mime: "image/jpeg" });
      await expectRejected(rec, deps(), /declared type/);
    });

    it("stored size different from the declared size", async () => {
      const bytes = await png();
      const rec = await upload(bytes, { declaredSize: bytes.byteLength + 1 });
      await expectRejected(rec, deps(), /does not match the declared size/);
    });

    it("file larger than the policy limit", async () => {
      const rec = await upload(await png());
      await expectRejected(rec, deps({ policy: { maxBytes: 100 } }), /at most 100 bytes/);
    });

    it("decompression bomb: too many pixels", async () => {
      const rec = await upload(await png(400, 300)); // 120k px, tiny on disk
      await expectRejected(rec, deps({ policy: { maxPixels: 10_000 } }), /pixel|exceeds/i);
    });

    it("corrupt image (valid signature, garbage body)", async () => {
      const real = await png();
      const corrupt = new Uint8Array(real.byteLength);
      corrupt.set(real.subarray(0, 40));
      corrupt.fill(0xab, 40);
      const rec = await upload(corrupt);
      await expectRejected(rec, deps(), /cannot be (read|processed)/);
    });

    it("truncated image", async () => {
      const real = await png(300, 300);
      const rec = await upload(real.subarray(0, Math.floor(real.byteLength / 2)));
      await expectRejected(rec, deps(), /cannot be (read|processed)/);
    });

    for (const [name, body] of [
      ["script element", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      ["onload handler", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect/></svg>'],
      ["external image", '<svg xmlns="http://www.w3.org/2000/svg"><image href="http://evil.example/p.png"/></svg>'],
    ] as const) {
      it(`SVG with ${name}`, async () => {
        const rec = await upload(enc(body), { filename: "a.svg", mime: "image/svg+xml" });
        await expectRejected(rec, deps(), /SVG/);
      });
    }

    it("malware detected by the scanner", async () => {
      const rec = await upload(await png());
      await expectRejected(rec, deps({ scanner: scannerReturning({ status: "infected", signature: "Eicar-Test" }) }), /malware detected: Eicar-Test/);
    });
  });

  describe("scanner gate", () => {
    it("scanner error is never a pass: throws for retry, asset stays PROCESSING, nothing is published", async () => {
      const rec = await upload(await png());
      await assert.rejects(processUpload(deps({ scanner: scannerReturning({ status: "error", reason: "clamd down" }) }), rec.id), /scanner unavailable/);
      assert.equal(repo.assetForUpload(rec.id)!.status, "PROCESSING");
      assert.deepEqual(await processedKeys(), []);
      assert.ok(await quarantine.head(rec.quarantineKey), "file stays in quarantine for the retry");
    });

    it("succeeds on retry once the scanner recovers", async () => {
      const rec = await upload(await png());
      let up = false;
      const flaky = scannerReturning(() => (up ? CLEAN : { status: "error", reason: "down" }));
      await assert.rejects(processUpload(deps({ scanner: flaky }), rec.id));
      up = true;
      assert.equal((await processUpload(deps({ scanner: flaky }), rec.id)).outcome, "ready");
    });

    it("scans before decoding: an infected file is never handed to the image decoder", async () => {
      const rec = await upload(await png());
      let scanned = false;
      const scanner: MalwareScanner = { name: "order", scan: async () => ((scanned = true), { status: "infected", signature: "x" }) };
      await processUpload(deps({ scanner }), rec.id);
      assert.ok(scanned);
      assert.deepEqual(await processedKeys(), []);
    });
  });

  describe("idempotency and failure handling", () => {
    it("processing the same upload twice (duplicate event) creates one asset and no extra objects", async () => {
      const rec = await upload(await png());
      const first = await processUpload(deps(), rec.id);
      const keys = await processedKeys();
      const second = await processUpload(deps(), rec.id);
      assert.equal(first.outcome, "ready");
      assert.equal(second.outcome, "already_done");
      assert.equal(repo.assets.size, 1);
      assert.deepEqual(await processedKeys(), keys);
    });

    it("partial storage failure never yields READY; a retry then completes cleanly", async () => {
      const rec = await upload(await png());
      let puts = 0;
      const flakyProcessed: ObjectStorage = Object.create(processed, {
        put: {
          value: async (key: string, body: Uint8Array, o?: { contentType?: string }) => {
            if (++puts === 4) throw new Error("storage hiccup");
            return processed.put(key, body, o);
          },
        },
      });
      await assert.rejects(processUpload(deps({ processed: flakyProcessed }), rec.id), /storage hiccup/);
      const asset = repo.assetForUpload(rec.id)!;
      assert.equal(asset.status, "PROCESSING", "not READY after a partial write");
      assert.equal(asset.variants.length, 0, "no variant records until everything is stored");
      assert.ok(await quarantine.head(rec.quarantineKey), "source is kept for the retry");

      assert.equal((await processUpload(deps(), rec.id)).outcome, "ready");
      assert.equal(repo.assetForUpload(rec.id)!.variants.length, 9);
      assert.equal(repo.assets.size, 1);
    });

    it("missing uploaded object is retryable, not a rejection", async () => {
      const rec = await upload(await png());
      await quarantine.delete(rec.quarantineKey);
      await assert.rejects(processUpload(deps(), rec.id), /not found/);
      assert.equal(repo.assetForUpload(rec.id)!.status, "PROCESSING");
    });

    it("unknown upload id is a permanent error", async () => {
      await assert.rejects(processUpload(deps(), randomUUID()), PermanentJobError);
    });
  });

  describe("queue handler", () => {
    const job = (payload: unknown, attempt = 1, maxAttempts = 5) => ({ id: "j", name: "media.process", payload, attempt, maxAttempts });

    it("rejects malformed payloads permanently", async () => {
      const h = createMediaProcessHandler(deps());
      await assert.rejects(h(job({ uploadId: "not-a-uuid" })), PermanentJobError);
      await assert.rejects(h(job(null)), PermanentJobError);
    });

    it("marks the asset FAILED only when the final attempt fails", async () => {
      const rec = await upload(await png());
      const h = createMediaProcessHandler(deps({ scanner: scannerReturning({ status: "error", reason: "down" }) }));
      await assert.rejects(h(job({ uploadId: rec.id }, 2, 5)));
      assert.equal(repo.assetForUpload(rec.id)!.status, "PROCESSING");
      await assert.rejects(h(job({ uploadId: rec.id }, 5, 5)));
      assert.equal(repo.assetForUpload(rec.id)!.status, "FAILED");
    });
  });
});
