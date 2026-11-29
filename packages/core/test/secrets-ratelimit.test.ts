import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MemoryRateLimiter, SecretBox, signWebhook, verifyWebhookSignature } from "../src/index.ts";
import { rateLimiterContract } from "../src/testing/index.ts";

const KEY = "ab".repeat(32);

describe("SecretBox", () => {
  it("round-trips and uses a fresh IV each time", () => {
    const box = new SecretBox(KEY);
    const a = box.seal("whsec_123");
    const b = box.seal("whsec_123");
    assert.notEqual(a, b);
    assert.equal(box.open(a), "whsec_123");
  });
  it("detects tampering and wrong keys", () => {
    const box = new SecretBox(KEY);
    const sealed = box.seal("secret");
    const parts = sealed.split(".");
    const flipped = [parts[0], parts[1], parts[2], Buffer.from("XXXX").toString("base64url")].join(".");
    assert.throws(() => box.open(flipped));
    assert.throws(() => new SecretBox("cd".repeat(32)).open(sealed));
    assert.throws(() => box.open("garbage"));
    assert.throws(() => new SecretBox("short"));
  });
});

describe("webhook signatures", () => {
  const body = JSON.stringify({ event: "entry.published" });
  it("verifies a fresh signature and rejects changed bodies, wrong secrets and old timestamps", () => {
    const t = 1_800_000_000;
    const h = signWebhook("s3cret", body, t);
    assert.ok(verifyWebhookSignature("s3cret", body, h, { now: t + 10 }));
    assert.ok(!verifyWebhookSignature("s3cret", body + " ", h, { now: t }));
    assert.ok(!verifyWebhookSignature("other", body, h, { now: t }));
    assert.ok(!verifyWebhookSignature("s3cret", body, h, { now: t + 301 }));
    assert.ok(!verifyWebhookSignature("s3cret", body, "t=abc,v1=zz", { now: t }));
  });
});

rateLimiterContract("memory", async (clock) => ({ limiter: new MemoryRateLimiter({ now: () => clock.now }), cleanup: async () => {} }));
