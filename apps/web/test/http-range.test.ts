import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseRange, rangedResponse } from "../src/app/api/media/range.ts";

describe("HTTP ranges", () => {
  it("parses single ranges", () => {
    assert.deepEqual(parseRange(null, 100), { kind: "full" });
    assert.deepEqual(parseRange("bytes=0-9", 100), { kind: "partial", start: 0, end: 9 });
    assert.deepEqual(parseRange("bytes=90-", 100), { kind: "partial", start: 90, end: 99 });
    assert.deepEqual(parseRange("bytes=-10", 100), { kind: "partial", start: 90, end: 99 });
    assert.deepEqual(parseRange("bytes=-500", 100), { kind: "partial", start: 0, end: 99 });
    assert.deepEqual(parseRange("bytes=50-5000", 100), { kind: "partial", start: 50, end: 99 });
  });
  it("ignores unsupported and invalid headers, refuses unsatisfiable ones", () => {
    assert.deepEqual(parseRange("bytes=0-1,5-6", 100), { kind: "full" });
    assert.deepEqual(parseRange("items=0-1", 100), { kind: "full" });
    assert.deepEqual(parseRange("bytes=9-3", 100), { kind: "full" });
    assert.deepEqual(parseRange("bytes=100-", 100), { kind: "unsatisfiable" });
    assert.deepEqual(parseRange("bytes=-0", 100), { kind: "unsatisfiable" });
  });
  it("builds 200, 206 and 416 responses", async () => {
    const body = new Uint8Array(Array.from({ length: 10 }, (_, i) => i));
    const full = rangedResponse(body, null, { "Content-Type": "video/mp4" });
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("accept-ranges"), "bytes");
    assert.equal((await full.arrayBuffer()).byteLength, 10);
    const part = rangedResponse(body, "bytes=2-4", {});
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 2-4/10");
    assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], [2, 3, 4]);
    const bad = rangedResponse(body, "bytes=20-", {});
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get("content-range"), "bytes */10");
  });
});
