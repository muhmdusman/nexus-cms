import assert from "node:assert/strict";
import { createServer, type Server } from "node:net";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ClamAvScanner, ConsoleEmailSender, LocalAssetDelivery, LocalFsStorage, NoopScanner, parseClamReply, type UploadParams } from "../src/index.ts";
import { scannerContract } from "../src/testing/index.ts";

const SECRET = "s".repeat(40);
const enc = (s: string) => new TextEncoder().encode(s);

describe("LocalFsStorage signed uploads", () => {
  const setup = async (now = () => new Date("2026-01-01T00:00:00Z")) => {
    const dir = await mkdtemp(join(tmpdir(), "nexus-up-"));
    const storage = new LocalFsStorage({ rootDir: dir, publicBaseUrl: "http://localhost:3000", signingSecret: SECRET, now });
    return { dir, storage, cleanup: () => rm(dir, { recursive: true, force: true }) };
  };
  const paramsFrom = (url: string): UploadParams => {
    const q = new URL(url).searchParams;
    return { key: q.get("key")!, contentType: q.get("ct")!, sizeBytes: Number(q.get("size")), exp: Number(q.get("exp")), sig: q.get("sig")! };
  };

  it("accepts a valid upload and stores it under quarantine", async () => {
    const { storage, cleanup } = await setup();
    try {
      const t = await storage.createUploadTarget({ key: "quarantine/o/u/a.png", contentType: "image/png", sizeBytes: 5, expiresInSeconds: 60 });
      const r = await storage.acceptUpload(paramsFrom(t.url), enc("12345"), "image/png");
      assert.ok(r.ok);
      assert.equal((await storage.head("quarantine/o/u/a.png"))?.size, 5);
    } finally {
      await cleanup();
    }
  });

  it("rejects tampering, oversize bodies, wrong content type, expiry and foreign prefixes", async () => {
    let now = new Date("2026-01-01T00:00:00Z");
    const { storage, dir, cleanup } = await setup(() => now);
    try {
      const t = await storage.createUploadTarget({ key: "quarantine/o/u/a.png", contentType: "image/png", sizeBytes: 4, expiresInSeconds: 60 });
      const p = paramsFrom(t.url);
      const code = async (params: UploadParams, body: string, ct: string) => {
        const r = await storage.acceptUpload(params, enc(body), ct);
        return r.ok ? "ok" : r.error.code;
      };
      assert.equal(await code({ ...p, key: "quarantine/o/u/other.png" }, "1234", "image/png"), "bad_signature");
      assert.equal(await code({ ...p, sizeBytes: 1_000_000 }, "1234", "image/png"), "bad_signature");
      assert.equal(await code({ ...p, sig: "zz" }, "1234", "image/png"), "bad_signature");
      assert.equal(await code(p, "12345", "image/png"), "size_mismatch");
      assert.equal(await code(p, "12", "image/png"), "size_mismatch", "smaller bodies are rejected too: the size is exact");
      assert.equal(await code(p, "1234", "text/html"), "content_type_mismatch");
      assert.equal(await code({ ...p, key: "../x" }, "1234", "image/png"), "invalid_key");
      now = new Date(now.getTime() + 61_000);
      assert.equal(await code(p, "1234", "image/png"), "expired");
      assert.deepEqual(await readdir(dir).then((e) => e.sort()), [], "nothing is written on rejection");
    } finally {
      await cleanup();
    }
  });

  it("refuses to issue upload targets outside quarantine, and refuses a signed key outside it", async () => {
    const { storage, cleanup } = await setup();
    try {
      await assert.rejects(storage.createUploadTarget({ key: "processed/o/s/m/original/a.png", contentType: "image/png", sizeBytes: 1, expiresInSeconds: 60 }));
      const open = new LocalFsStorage({ rootDir: tmpdir(), publicBaseUrl: "http://x", signingSecret: SECRET, uploadPrefix: "" });
      const t = await open.createUploadTarget({ key: "processed/a/b", contentType: "image/png", sizeBytes: 1, expiresInSeconds: 60 });
      const r = await storage.acceptUpload(paramsFrom(t.url), enc("1"), "image/png");
      assert.ok(!r.ok); // same secret, valid signature, but this instance only allows quarantine/
      assert.equal(r.error.code, "forbidden_prefix");
    } finally {
      await cleanup();
    }
  });

  it("requires a long signing secret", () => {
    assert.throws(() => new LocalFsStorage({ rootDir: "/tmp/x", publicBaseUrl: "http://x", signingSecret: "short" }));
  });
});

describe("LocalAssetDelivery", () => {
  let now = new Date("2026-01-01T00:00:00Z");
  const d = new LocalAssetDelivery({ publicBaseUrl: "http://localhost:3000/", signingSecret: SECRET, now: () => now });

  it("builds URLs for processed keys only", () => {
    assert.equal(d.publicUrl("processed/o/s/m/webp/a b.webp"), "http://localhost:3000/assets/processed/o/s/m/webp/a%20b.webp");
    assert.throws(() => d.publicUrl("quarantine/o/u/a.png"));
    assert.throws(() => d.publicUrl("processed/../quarantine/x"));
    assert.throws(() => d.publicUrl("processed/o/s/m/original/a.png"), /private/);
  });

  it("signs and verifies private URLs, rejecting tampering and expiry", async () => {
    const url = new URL(await d.signedUrl("processed/o/s/m/original/a.pdf", 60));
    const exp = Number(url.searchParams.get("exp"));
    const sig = url.searchParams.get("sig")!;
    assert.ok(d.verifySigned("processed/o/s/m/original/a.pdf", exp, sig));
    assert.ok(!d.verifySigned("processed/o/s/m/original/b.pdf", exp, sig));
    assert.ok(!d.verifySigned("processed/o/s/m/original/a.pdf", exp + 1, sig));
    now = new Date(now.getTime() + 61_000);
    assert.ok(!d.verifySigned("processed/o/s/m/original/a.pdf", exp, sig));
    await assert.rejects(d.signedUrl("quarantine/a/b", 60));
  });
});

describe("NoopScanner guards", () => {
  it("refuses production and missing acknowledgement", () => {
    assert.throws(() => new NoopScanner({ iUnderstandThisDoesNotScan: true }, { NODE_ENV: "production" }));
    assert.throws(() => new NoopScanner({} as never, { NODE_ENV: "test" }));
  });
});

describe("ClamAV scanner (fake clamd speaking the INSTREAM protocol)", () => {
  const EICAR = enc("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");

  /** Minimal clamd: parses zINSTREAM framing and flags the EICAR string. */
  function startFakeClamd(mode: "normal" | "garbage" | "hang" = "normal"): Promise<{ server: Server; port: number; received: () => Uint8Array }> {
    let received = new Uint8Array();
    return new Promise((resolve) => {
      const server = createServer((socket) => {
        let buf = Buffer.alloc(0);
        socket.on("data", (d: Buffer) => {
          buf = Buffer.concat([buf, d]);
          if (mode === "hang") return;
          if (buf.toString("latin1").startsWith("zPING\0")) {
            socket.end("PONG\0");
            return;
          }
          if (!buf.toString("latin1").startsWith("zINSTREAM\0")) return;
          let off = 10;
          const parts: Buffer[] = [];
          while (buf.length >= off + 4) {
            const len = buf.readUInt32BE(off);
            if (len === 0) {
              received = Buffer.concat(parts);
              const reply =
                mode === "garbage" ? "weird\0" : Buffer.concat(parts).includes(Buffer.from(EICAR)) ? "stream: Win.Test.EICAR_HDB-1 FOUND\0" : "stream: OK\0";
              socket.end(reply);
              return;
            }
            if (buf.length < off + 4 + len) return;
            parts.push(buf.subarray(off + 4, off + 4 + len));
            off += 4 + len;
          }
        });
        socket.on("error", () => {});
      });
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") throw new Error("no port");
        resolve({ server, port: addr.port, received: () => received });
      });
    });
  }

  scannerContract("clamav via fake clamd", async () => {
    const { server, port } = await startFakeClamd();
    return {
      scanner: new ClamAvScanner({ host: "127.0.0.1", port }),
      infected: EICAR,
      cleanup: async () => void server.close(),
    };
  });

  it("streams multi-chunk files intact", async () => {
    const { server, port, received } = await startFakeClamd();
    try {
      const big = new Uint8Array(200_000).map((_, i) => i % 251);
      const s = new ClamAvScanner({ host: "127.0.0.1", port, chunkBytes: 4096 });
      assert.deepEqual(await s.scan({ filename: "big.bin", bytes: big }), { status: "clean" });
      assert.deepEqual(Buffer.from(received()), Buffer.from(big));
      assert.equal(await s.ping(), true);
    } finally {
      server.close();
    }
  });

  it("never reports clean when the scanner is unreachable, silent, confused, or the file is too large", async () => {
    const down = new ClamAvScanner({ host: "127.0.0.1", port: 1, timeoutMs: 500 });
    assert.equal((await down.scan({ filename: "a", bytes: enc("x") })).status, "error");
    assert.equal(await down.ping(), false);

    const hang = await startFakeClamd("hang");
    const garbage = await startFakeClamd("garbage");
    try {
      const slow = new ClamAvScanner({ host: "127.0.0.1", port: hang.port, timeoutMs: 300 });
      assert.equal((await slow.scan({ filename: "a", bytes: enc("x") })).status, "error");
      const odd = new ClamAvScanner({ host: "127.0.0.1", port: garbage.port });
      assert.equal((await odd.scan({ filename: "a", bytes: enc("x") })).status, "error");
      const small = new ClamAvScanner({ host: "127.0.0.1", port: garbage.port, maxBytes: 3 });
      assert.equal((await small.scan({ filename: "a", bytes: enc("toolong") })).status, "error");
    } finally {
      hang.server.close();
      garbage.server.close();
    }
  });

  it("parses clamd replies", () => {
    assert.deepEqual(parseClamReply("stream: OK"), { status: "clean" });
    assert.deepEqual(parseClamReply("stream: Eicar-Signature FOUND"), { status: "infected", signature: "Eicar-Signature" });
    assert.equal(parseClamReply("INSTREAM size limit exceeded. ERROR").status, "error");
    assert.equal(parseClamReply("").status, "error");
  });
});

describe("ConsoleEmailSender", () => {
  it("writes the message so links are visible in dev", async () => {
    const lines: string[] = [];
    await new ConsoleEmailSender({ write: (l) => lines.push(l) }).send({ to: "a@b.co", subject: "Hi", text: "link: http://x" });
    assert.match(lines[0]!, /To: a@b\.co/);
    assert.match(lines[0]!, /link: http:\/\/x/);
  });
});
