import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { LocalFsStorage, type MalwareScanner } from "@nexus-cms/core";
import {
  detectType,
  DisabledVideoProcessor,
  FfmpegVideoProcessor,
  findPdfProblem,
  MemoryMediaRepository,
  processUpload,
  type UploadRecord,
} from "../src/index.ts";

const SECRET = "v".repeat(40);
const clean: MalwareScanner = { name: "test", scan: async () => ({ status: "clean" }) };

function pdf(extra = ""): Uint8Array {
  const body = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R ${extra} >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

const ffmpegAvailable = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
if (!ffmpegAvailable && process.env.NEXUS_REQUIRE_FFMPEG === "1") throw new Error("ffmpeg is required (NEXUS_REQUIRE_FFMPEG=1)");

describe("detection of video and documents", () => {
  it("recognizes MP4, QuickTime, WebM and PDF by content, and not HEIF/AVIF as video", () => {
    const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode(`ftyp${brand}`), 0, 0, 0, 0]);
    assert.equal(detectType(ftyp("isom"))?.mime, "video/mp4");
    assert.equal(detectType(ftyp("qt  "))?.mime, "video/quicktime");
    assert.equal(detectType(ftyp("avif"))?.mime, "image/avif");
    assert.equal(detectType(ftyp("heic")), null);
    assert.equal(detectType(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new TextEncoder().encode("....webm....")]))?.mime, "video/webm");
    assert.equal(detectType(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new TextEncoder().encode("....matroska")])), null);
    assert.equal(detectType(pdf())?.kind, "document");
  });

  it("PDF active content and truncation are refused", () => {
    assert.equal(findPdfProblem(pdf()), null);
    assert.match(findPdfProblem(pdf("/OpenAction << /S /JavaScript /JS (app.alert(1)) >>")) ?? "", /JavaScript/);
    assert.match(findPdfProblem(pdf("/OpenAction << /S /Launch /F (cmd.exe) >>")) ?? "", /launch/);
    assert.match(findPdfProblem(pdf("/Names << /EmbeddedFiles 4 0 R >>")) ?? "", /embedded/);
    assert.match(findPdfProblem(new TextEncoder().encode("%PDF-1.4\n1 0 obj")) ?? "", /truncated/);
  });
});

describe("pipeline: documents and videos", () => {
  let dirs: string[] = [];
  let quarantine: LocalFsStorage;
  let processed: LocalFsStorage;
  let repo: MemoryMediaRepository;
  before(async () => {
    dirs = [await mkdtemp(join(tmpdir(), "nexus-vq-")), await mkdtemp(join(tmpdir(), "nexus-vp-"))];
    quarantine = new LocalFsStorage({ rootDir: dirs[0]!, publicBaseUrl: "http://x", signingSecret: SECRET });
    processed = new LocalFsStorage({ rootDir: dirs[1]!, publicBaseUrl: "http://x", signingSecret: SECRET });
    repo = new MemoryMediaRepository();
  });
  after(async () => {
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
  });

  async function upload(bytes: Uint8Array, filename: string, mime: string): Promise<UploadRecord> {
    const id = randomUUID();
    const rec: UploadRecord = {
      id,
      organizationId: randomUUID(),
      siteId: randomUUID(),
      createdBy: randomUUID(),
      quarantineKey: `quarantine/o/${id}/${filename}`,
      declaredFilename: filename,
      declaredMime: mime,
      declaredSize: bytes.byteLength,
      status: "UPLOADED",
    };
    await quarantine.put(rec.quarantineKey, bytes, { contentType: mime });
    repo.addUpload(rec);
    return rec;
  }

  it("a PDF is stored unchanged as a private original and a deliverable file", async () => {
    const bytes = pdf();
    const rec = await upload(bytes, "guide.pdf", "application/pdf");
    const out = await processUpload({ quarantine, processed, scanner: clean, repo }, rec.id);
    assert.equal(out.outcome, "ready");
    const a = repo.assetForUpload(rec.id)!;
    assert.equal(a.ready?.kind, "document");
    assert.deepEqual(a.variants.map((v) => v.variant).sort(), ["file", "original"]);
    for (const v of a.variants) assert.deepEqual(Buffer.from((await processed.get(v.storageKey))!.body), Buffer.from(bytes));
    assert.equal(a.ready?.metadata.pages, 1);
  });

  it("a PDF with JavaScript is rejected and never stored", async () => {
    const rec = await upload(pdf("/AA << /O << /S /JavaScript /JS (x) >> >>"), "evil.pdf", "application/pdf");
    const out = await processUpload({ quarantine, processed, scanner: clean, repo }, rec.id);
    assert.equal(out.outcome, "rejected");
    assert.equal(repo.assetForUpload(rec.id)!.variants.length, 0);
  });

  it("videos are rejected with a clear reason when video processing is disabled", async () => {
    const ftyp = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypisom"), 0, 0, 0, 0, ...new Uint8Array(100)]);
    const rec = await upload(ftyp, "clip.mp4", "video/mp4");
    const out = await processUpload({ quarantine, processed, scanner: clean, repo, video: new DisabledVideoProcessor() }, rec.id);
    assert.ok(out.outcome === "rejected" && /not enabled/.test(out.reason));
  });

  it("per-kind size limits apply", async () => {
    const rec = await upload(pdf(), "big.pdf", "application/pdf");
    const out = await processUpload({ quarantine, processed, scanner: clean, repo, policy: { maxDocumentBytes: 10 } }, rec.id);
    assert.ok(out.outcome === "rejected" && /at most 10 bytes/.test(out.reason));
  });

  describe("with ffmpeg", { skip: !ffmpegAvailable && "ffmpeg not installed" }, () => {
    let sample: Uint8Array;
    before(async () => {
      const dir = await mkdtemp(join(tmpdir(), "nexus-vs-"));
      const file = join(dir, "s.mov");
      // 2 seconds, 640x360, test pattern with a tone: a QuickTime source that must be converted.
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=640x360:rate=25",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440",
        "-t",
        "2",
        "-c:v",
        "mpeg4",
        "-c:a",
        "aac",
        "-shortest",
        file,
      ]);
      sample = new Uint8Array(await readFile(file));
      await rm(dir, { recursive: true, force: true });
    });

    it("probes and transcodes to H.264 MP4 with a poster and thumbnails", async () => {
      const rec = await upload(sample, "clip.mov", "video/quicktime");
      const video = new FfmpegVideoProcessor();
      assert.ok(await video.available());
      const out = await processUpload({ quarantine, processed, scanner: clean, repo, video }, rec.id);
      assert.equal(out.outcome, "ready", JSON.stringify(out));
      const a = repo.assetForUpload(rec.id)!;
      assert.equal(a.ready?.kind, "video");
      assert.ok(Math.abs((a.ready?.durationSeconds ?? 0) - 2) < 0.3);
      const names = a.variants.map((v) => v.variant).sort();
      assert.deepEqual(names, ["medium", "original", "poster", "small", "thumbnail", "video"]);
      const mp4 = a.variants.find((v) => v.variant === "video")!;
      assert.equal(mp4.width, 640);
      const probe = await video.probe((await processed.get(mp4.storageKey))!.body);
      assert.equal(probe.videoCodec, "h264");
      assert.equal(probe.audioCodec, "aac");
    });

    it("downscales tall videos and enforces the duration limit", async () => {
      const rec = await upload(sample, "small.mov", "video/quicktime");
      const out = await processUpload(
        { quarantine, processed, scanner: clean, repo, video: new FfmpegVideoProcessor(), policy: { videoMaxHeight: 180 } },
        rec.id,
      );
      assert.equal(out.outcome, "ready");
      assert.equal(repo.assetForUpload(rec.id)!.variants.find((v) => v.variant === "video")?.height, 180);
      const long = await upload(sample, "long.mov", "video/quicktime");
      const r = await processUpload(
        { quarantine, processed, scanner: clean, repo, video: new FfmpegVideoProcessor(), policy: { maxVideoSeconds: 1 } },
        long.id,
      );
      assert.ok(r.outcome === "rejected" && /at most 1 seconds/.test(r.reason));
    });

    it("a file with a video signature but garbage content is rejected, not retried", async () => {
      const bogus = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypisom"), 0, 0, 0, 0, ...new Uint8Array(5000).fill(7)]);
      const rec = await upload(bogus, "bogus.mp4", "video/mp4");
      const out = await processUpload({ quarantine, processed, scanner: clean, repo, video: new FfmpegVideoProcessor() }, rec.id);
      assert.ok(out.outcome === "rejected" && /readable video|no video stream/.test(out.reason), JSON.stringify(out));
    });
  });
});
