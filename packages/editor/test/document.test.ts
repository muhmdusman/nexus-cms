import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyDocument, extractAssetIds, isSafeHref, LIMITS, plainText, validateDocument, wordCount } from "../src/index.ts";

const ASSET = "11111111-2222-4333-8444-555555555555";
const doc = (...content: unknown[]) => ({ version: 1, type: "doc", content });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const text = (t: string, marks?: unknown[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });

const ok = (input: unknown) => {
  const r = validateDocument(input);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("; "));
  return r.value;
};
const bad = (input: unknown, re?: RegExp) => {
  const r = validateDocument(input);
  assert.ok(!r.ok, "expected the document to be rejected");
  if (re) assert.match(r.errors.join("; "), re);
};

describe("validateDocument: accepts normal content", () => {
  it("accepts the empty document", () => {
    ok(emptyDocument());
  });

  it("accepts headings, lists, quotes, code, rules, links, marks and images", () => {
    const value = ok(
      doc(
        { type: "heading", attrs: { level: 2 }, content: [text("Title")] },
        p(text("Hello "), text("bold", [{ type: "bold" }]), text(" and "), text("link", [{ type: "link", attrs: { href: "https://example.com/a?b=1" } }])),
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [p(text("one")), { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p(text("nested"))] }] }],
            },
          ],
        },
        { type: "blockquote", content: [p(text("quote"))] },
        { type: "codeBlock", attrs: { language: "ts" }, content: [text("const a = 1;")] },
        { type: "horizontalRule" },
        { type: "image", attrs: { assetId: ASSET, alt: "A picture" } },
      ),
    );
    assert.equal(value.content.length, 7);
    assert.deepEqual(extractAssetIds(value), [ASSET]);
  });

  it("allows relative and fragment links and mailto/tel", () => {
    for (const href of ["/about", "#section", "mailto:a@b.co", "tel:+123456", "http://example.com"]) {
      ok(doc(p(text("x", [{ type: "link", attrs: { href } }]))));
    }
  });
});

describe("validateDocument: normalization drops everything not allow-listed", () => {
  it("drops unknown attributes and keeps only the link href", () => {
    const value = ok(
      doc({
        type: "paragraph",
        attrs: { class: "x", style: "color:red", onclick: "alert(1)" },
        content: [text("a", [{ type: "link", attrs: { href: "https://a.co", target: "_blank", rel: "opener", class: "big" } }])],
      }),
    );
    const para = value.content[0]!;
    assert.equal(para.attrs, undefined);
    assert.deepEqual(para.content![0]!.marks, [{ type: "link", attrs: { href: "https://a.co" } }]);
  });

  it("de-duplicates repeated marks and lowercases asset ids", () => {
    const value = ok(doc(p(text("x", [{ type: "bold" }, { type: "bold" }])), { type: "image", attrs: { assetId: ASSET.toUpperCase() } }));
    assert.equal(value.content[0]!.content![0]!.marks!.length, 1);
    assert.equal(value.content[1]!.attrs!.assetId, ASSET);
  });
});

describe("validateDocument: XSS and structure attacks are rejected", () => {
  const evilLinks = [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "java\tscript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "//evil.example/x",
    "file:///etc/passwd",
    "blob:https://a.co/uuid",
    "",
  ];
  for (const href of evilLinks) {
    it(`rejects link ${JSON.stringify(href)}`, () => bad(doc(p(text("x", [{ type: "link", attrs: { href } }]))), /link URL/));
  }

  it("rejects a link mark without href", () => bad(doc(p(text("x", [{ type: "link" }])))));
  it("rejects unknown node types (script, iframe, html)", () => {
    for (const type of ["script", "iframe", "html", "rawHtml", "style", "object"]) bad(doc({ type, content: [] }), /not allowed/);
    // "embed" is an allow-listed node since v1 gained embeds, but only with a valid provider and id.
    bad(doc({ type: "embed", content: [] }), /attrs/);
  });
  it("rejects unknown marks", () => bad(doc(p(text("x", [{ type: "highlightWithStyle", attrs: { style: "x" } }]))), /unknown mark/));
  it("treats HTML inside text as plain data (the renderer escapes it)", () => {
    ok(doc(p(text("<script>alert(1)</script>"))));
  });
  it("rejects images with a non-uuid asset id (no URLs, no paths)", () => {
    bad(doc({ type: "image", attrs: { assetId: "https://evil.example/x.png" } }));
    bad(doc({ type: "image", attrs: { assetId: "../../etc/passwd" } }));
    bad(doc({ type: "image", attrs: {} }));
  });
  it("rejects invalid heading levels and code languages", () => {
    bad(doc({ type: "heading", attrs: { level: 9 }, content: [text("x")] }));
    bad(doc({ type: "heading", attrs: { level: "2" }, content: [text("x")] }));
    bad(doc({ type: "codeBlock", attrs: { language: 'x" onmouseover="alert(1)' }, content: [text("x")] }));
  });
  it("rejects text where it does not belong and marks inside code blocks", () => {
    bad(doc(text("loose text")), /not allowed inside "doc"/);
    bad(doc({ type: "bulletList", content: [text("x")] }));
    bad(doc({ type: "codeBlock", content: [text("x", [{ type: "bold" }])] }), /cannot contain marks/);
  });
  it("rejects leaf nodes with content, empty lists and block nodes inside paragraphs", () => {
    bad(doc({ type: "horizontalRule", content: [p()] }));
    bad(doc({ type: "bulletList", content: [] }));
    bad(doc(p({ type: "heading", attrs: { level: 1 } })));
  });
  it("rejects wrong envelopes", () => {
    for (const v of [
      null,
      [],
      "x",
      1,
      {},
      { version: 2, type: "doc", content: [] },
      { version: 1, type: "page", content: [] },
      { version: 1, type: "doc" },
      { version: 1, type: "doc", content: {} },
    ])
      bad(v);
  });
  it("rejects prototype-pollution style payloads without mutating Object.prototype", () => {
    const payload = JSON.parse(
      '{"version":1,"type":"doc","content":[{"type":"paragraph","attrs":{"__proto__":{"polluted":true}},"content":[{"type":"text","text":"x"}]}]}',
    );
    ok(payload);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });
  it("enforces depth, node-count and text limits", () => {
    let nested: unknown = p(text("deep"));
    for (let i = 0; i < LIMITS.maxDepth + 2; i++) nested = { type: "blockquote", content: [nested] };
    bad(doc(nested), /nesting deeper/);
    bad(doc(...Array.from({ length: LIMITS.maxNodes + 1 }, () => ({ type: "horizontalRule" }))), /more than/);
    bad(doc(p(text("x".repeat(LIMITS.maxTotalText + 1)))), /exceeds/);
  });
});

describe("isSafeHref", () => {
  it("is false for non-strings", () => {
    for (const v of [undefined, null, 1, {}, []]) assert.equal(isSafeHref(v), false);
  });
});

describe("helpers", () => {
  it("extracts text and counts words", () => {
    const value = ok(doc({ type: "heading", attrs: { level: 1 }, content: [text("Hello world")] }, p(text("One two three"))));
    assert.equal(plainText(value), "Hello world\nOne two three");
    assert.equal(wordCount(value), 5);
    assert.equal(wordCount(emptyDocument()), 0);
  });
});
