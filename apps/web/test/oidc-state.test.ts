import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { SecretBox } from "../../../packages/core/src/secrets.ts";
import { OIDC_STATE_TTL_SECONDS, oidcErrorMessage, openOidcAttempt, sealOidcAttempt, stateMatches } from "../src/app/auth/oidc/state.ts";

const box = new SecretBox(randomBytes(32).toString("hex"));
const tok = () => randomBytes(24).toString("base64url");
const attempt = { state: tok(), nonce: tok(), codeVerifier: randomBytes(32).toString("base64url"), next: "/dashboard/profile" };

describe("OIDC attempt cookie", () => {
  it("round-trips and is opaque", () => {
    const sealed = sealOidcAttempt(box, attempt, 1_000);
    assert.ok(!sealed.includes(attempt.codeVerifier) && !sealed.includes(attempt.state));
    assert.match(sealed, /^[A-Za-z0-9._-]+$/, "cookie-safe characters only");
    assert.deepEqual(openOidcAttempt(box, sealed, 2_000), attempt);
  });

  it("expires after the TTL", () => {
    const sealed = sealOidcAttempt(box, attempt, 0);
    assert.ok(openOidcAttempt(box, sealed, OIDC_STATE_TTL_SECONDS * 1000 - 1));
    assert.equal(openOidcAttempt(box, sealed, OIDC_STATE_TTL_SECONDS * 1000), null);
  });

  it("rejects tampering, other keys, garbage and missing values", () => {
    const sealed = sealOidcAttempt(box, attempt);
    const parts = sealed.split(".");
    const ct = Buffer.from(parts[3]!, "base64url");
    ct[0] = ct[0]! ^ 1;
    parts[3] = ct.toString("base64url");
    assert.equal(openOidcAttempt(box, parts.join(".")), null);
    assert.equal(openOidcAttempt(new SecretBox(randomBytes(32).toString("hex")), sealed), null);
    assert.equal(openOidcAttempt(box, "not-a-cookie"), null);
    assert.equal(openOidcAttempt(box, undefined), null);
    assert.equal(openOidcAttempt(box, ""), null);
    assert.equal(openOidcAttempt(box, box.seal(JSON.stringify({ v: 1, exp: Date.now() + 1e6, state: "short" }))), null);
    assert.equal(openOidcAttempt(box, box.seal("[]")), null);
  });

  it("compares state in constant time and exactly", () => {
    assert.ok(stateMatches(attempt.state, attempt.state));
    assert.ok(!stateMatches(attempt.state, `${attempt.state}x`));
    assert.ok(!stateMatches(attempt.state, null));
    assert.ok(!stateMatches(attempt.state, tok()));
  });

  it("maps only known error codes", () => {
    assert.ok(oidcErrorMessage("oidc_state"));
    assert.equal(oidcErrorMessage("<script>"), null);
    assert.equal(oidcErrorMessage(undefined), null);
  });
});
