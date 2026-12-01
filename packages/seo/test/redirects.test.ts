import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizePath, type RedirectType, resolveRedirectChain, slugSuggestions, validateRedirect } from "../src/index.ts";

describe("normalizePath", () => {
  it("canonicalizes site paths", () => {
    const cases: Array<[string, string]> = [
      ["/", "/"],
      ["/a/b/", "/a/b"],
      ["a/b", "/a/b"],
      ["/a//b///c", "/a/b/c"],
      ["/a/./b", "/a/b"],
      ["/a?x=1#frag", "/a"],
      ["/caf%C3%A9", "/caf%c3%a9"],
      ["/café", "/caf%c3%a9"],
      ["/my page", "/my%20page"],
      ["  /padded  ", "/padded"],
      ["/Keep-Case", "/Keep-Case"],
    ];
    for (const [input, expected] of cases) assert.equal(normalizePath(input), expected, input);
  });
  it("rejects unsafe or invalid input", () => {
    for (const input of [
      "",
      "?only=query",
      "//evil.com",
      "//evil.com/x",
      "/\\evil.com",
      "/a/../b",
      "..",
      "/a/%2E%2E/b",
      "/a/.%2e",
      "/a\nb",
      "/a\u0000",
      "http://a.co/x",
      "javascript:alert(1)",
      "/a%zz",
      "/a%2",
      `/${"a".repeat(2048)}`,
    ]) {
      assert.equal(normalizePath(input), null, JSON.stringify(input));
    }
    assert.equal(normalizePath(`/${"a".repeat(2047)}`)?.length, 2048);
  });
});

describe("validateRedirect", () => {
  it("accepts site paths and absolute URLs", () => {
    assert.deepEqual(validateRedirect({ source: "/Old/", destination: "/new?utm=x", type: 301 }), {
      ok: true,
      value: { source: "/Old", destination: "/new", type: 301 },
    });
    assert.deepEqual(validateRedirect({ source: "/old", destination: "https://other.example/x?y=1", type: "308" }), {
      ok: true,
      value: { source: "/old", destination: "https://other.example/x?y=1", type: 308 },
    });
  });
  it("rejects bad sources, destinations, types and self-redirects", () => {
    const err = (input: Parameters<typeof validateRedirect>[0]): string => {
      const r = validateRedirect(input);
      assert.equal(r.ok, false);
      return r.ok ? "" : r.error;
    };
    assert.match(err({ source: "//evil", destination: "/x", type: 301 }), /Source/);
    assert.match(err({ source: "/a", destination: "javascript:alert(1)", type: 301 }), /Destination/);
    assert.match(err({ source: "/a", destination: "//evil.com", type: 301 }), /Destination/);
    assert.match(err({ source: "/a", destination: "/b/../c", type: 301 }), /Destination/);
    assert.match(err({ source: "/a", destination: "/b", type: 303 }), /Type/);
    assert.match(err({ source: "/a", destination: "/b", type: "abc" }), /Type/);
    assert.match(err({ source: "/a/", destination: "/a?x", type: 302 }), /same path/);
  });
});

describe("resolveRedirectChain", () => {
  const table = (rules: Record<string, [string, RedirectType]>) => (p: string) => (rules[p] ? { destination: rules[p][0], type: rules[p][1] } : null);

  it("returns null when there is no redirect", () => {
    assert.equal(resolveRedirectChain("/a", table({})), null);
    assert.equal(resolveRedirectChain("//evil", table({})), null);
  });
  it("follows site paths and normalizes them before lookup", () => {
    assert.deepEqual(resolveRedirectChain("/a/", table({ "/a": ["/b/", 301], "/b": ["/c", 301] })), { destination: "/c", type: 301, hops: 2 });
  });
  it("stops at absolute URLs", () => {
    assert.deepEqual(resolveRedirectChain("/a", table({ "/a": ["https://x.co/b", 302], "https://x.co/b": ["/c", 301] })), {
      destination: "https://x.co/b",
      type: 302,
      hops: 1,
    });
  });
  it("combines types: mixed permanent is 301, any temporary is 302", () => {
    assert.equal((resolveRedirectChain("/a", table({ "/a": ["/b", 308], "/b": ["/c", 301] })) as { type: number }).type, 301);
    assert.equal((resolveRedirectChain("/a", table({ "/a": ["/b", 301], "/b": ["/c", 307] })) as { type: number }).type, 302);
    assert.equal((resolveRedirectChain("/a", table({ "/a": ["/b", 307], "/b": ["/c", 307] })) as { type: number }).type, 307);
  });
  it("detects loops and over-long chains", () => {
    assert.deepEqual(resolveRedirectChain("/a", table({ "/a": ["/b", 301], "/b": ["/a", 301] })), { loop: true, reason: "cycle" });
    assert.deepEqual(resolveRedirectChain("/a", table({ "/a": ["/a/", 301] })), { loop: true, reason: "cycle" });
    const chain = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`/p${i}`, [`/p${i + 1}`, 301]])) as Record<string, [string, RedirectType]>;
    assert.deepEqual(resolveRedirectChain("/p0", table(chain)), { loop: true, reason: "max-hops" });
    assert.deepEqual(resolveRedirectChain("/p5", table(chain)), { destination: "/p10", type: 301, hops: 5 });
    assert.deepEqual(resolveRedirectChain("/p0", table(chain), 10), { destination: "/p10", type: 301, hops: 10 });
  });
  it("returns null for an invalid destination in the chain", () => {
    assert.equal(resolveRedirectChain("/a", table({ "/a": ["/b/../c", 301] })), null);
    assert.equal(resolveRedirectChain("/a", table({ "/a": ["javascript:x", 301] })), null);
  });
});

describe("slugSuggestions", () => {
  it("removes stop words, folds accents and limits words", () => {
    assert.deepEqual(slugSuggestions("The Ultimate Guide to Baking Crème Brûlée at Home in 2026"), [
      "ultimate-guide-baking-creme-brulee",
      "ultimate-guide-baking-creme",
      "ultimate-guide-baking",
    ]);
  });
  it("deduplicates short titles", () => {
    assert.deepEqual(slugSuggestions("Hello, World!"), ["hello-world"]);
  });
  it("keeps stop words when nothing else is left", () => {
    assert.deepEqual(slugSuggestions("To be or not to be"), ["to-be-or-not-to", "to-be-or-not", "to-be-or"]);
  });
  it("returns lowercase ASCII only, or nothing", () => {
    for (const s of slugSuggestions("Straße & Smørrebrød: Ærøskøbing")) assert.match(s, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.deepEqual(slugSuggestions("Straße"), ["strasse"]);
    assert.deepEqual(slugSuggestions("日本語のタイトル"), []);
    assert.deepEqual(slugSuggestions(""), []);
  });
  it("caps each suggestion at 75 characters", () => {
    for (const s of slugSuggestions(`${"a".repeat(30)} ${"b".repeat(30)} ${"c".repeat(30)}`)) assert.ok(s.length <= 75, s);
  });
});
