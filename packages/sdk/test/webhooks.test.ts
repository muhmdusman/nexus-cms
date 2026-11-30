import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { verifyWebhookSignature } from "../src/index.ts";

// Same format as signWebhook in packages/core/src/secrets.ts (reimplemented: the SDK must not depend on core).
const sign = (secret: string, body: string, t: number) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

const secret = "whsec_test_secret";
const body = JSON.stringify({ event: "entry.published", siteId: "s", occurredAt: "2026-01-01T00:00:00Z", data: { entryId: "e", path: "/hello" } });
const now = 1_800_000_000;

describe("verifyWebhookSignature", () => {
  it("accepts a valid signature (string and bytes)", () => {
    const h = sign(secret, body, now);
    assert.equal(verifyWebhookSignature(secret, h, body, { now }), true);
    assert.equal(verifyWebhookSignature(secret, h, new TextEncoder().encode(body), { now }), true);
  });
  it("rejects a wrong secret, a changed body, or a changed timestamp", () => {
    const h = sign(secret, body, now);
    assert.equal(verifyWebhookSignature("whsec_other", h, body, { now }), false);
    assert.equal(verifyWebhookSignature(secret, h, body + " ", { now }), false);
    assert.equal(verifyWebhookSignature(secret, h.replace(`t=${now}`, `t=${now + 1}`), body, { now }), false);
  });
  it("enforces the tolerance window", () => {
    const h = sign(secret, body, now - 301);
    assert.equal(verifyWebhookSignature(secret, h, body, { now }), false);
    assert.equal(verifyWebhookSignature(secret, h, body, { now, toleranceSeconds: 600 }), true);
    assert.equal(verifyWebhookSignature(secret, sign(secret, body, now + 400), body, { now }), false);
  });
  it("rejects malformed headers", () => {
    for (const h of [
      null,
      undefined,
      "",
      "t=abc,v1=00",
      `v1=${"a".repeat(64)}`,
      `t=${now}`,
      `t=${now},v1=${"z".repeat(64)}`,
      `t=${now},v1=${"a".repeat(63)}`,
    ]) {
      assert.equal(verifyWebhookSignature(secret, h, body, { now }), false, String(h));
    }
    assert.equal(verifyWebhookSignature("", sign("", body, now), body, { now }), false);
  });
  it("tolerates whitespace and extra signatures (rotation)", () => {
    const good = sign(secret, body, now).split(",")[1]!;
    assert.equal(verifyWebhookSignature(secret, `t=${now}, v1=${"0".repeat(64)}, ${good}`, body, { now }), true);
  });
});
