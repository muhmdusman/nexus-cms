import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getSchema } from "@tiptap/core";
import { renderDocument, validateDocument, type Document, type ResolvedImage } from "../src/index.ts";
import { createExtensions } from "../src/extensions.ts";

const ASSET = "11111111-2222-4333-8444-555555555555";
const resolveImage = (id: string): ResolvedImage | null =>
  id === ASSET
    ? {
        src: "/assets/a/medium/image.webp",
        width: 960,
        height: 540,
        sources: [
          { type: "image/avif", srcSet: "/assets/a/medium/image.avif" },
          { type: "image/webp", srcSet: "/assets/a/medium/image.webp" },
        ],
      }
    : null;

const html = (input: unknown): string => {
  const r = validateDocument(input);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("; "));
  return renderToStaticMarkup(renderDocument(r.value, { resolveImage }));
};
const doc = (...content: unknown[]) => ({ version: 1, type: "doc", content });
const text = (t: string, marks?: unknown[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });

describe("renderDocument", () => {
  it("renders structure, marks and links", () => {
    const out = html(
      doc(
        { type: "heading", attrs: { level: 2 }, content: [text("Title")] },
        {
          type: "paragraph",
          content: [
            text("a "),
            text("b", [{ type: "bold" }, { type: "italic" }]),
            text(" "),
            text("site", [{ type: "link", attrs: { href: "https://example.com/x" } }]),
          ],
        },
        { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [text("i")] }] }] },
        { type: "codeBlock", attrs: { language: "ts" }, content: [text("a < b")] },
        { type: "horizontalRule" },
      ),
    );
    assert.match(out, /<h2>Title<\/h2>/);
    assert.match(out, /<strong><em>b<\/em><\/strong>/);
    assert.match(out, /<a href="https:\/\/example\.com\/x" rel="noopener noreferrer nofollow ugc">site<\/a>/);
    assert.match(out, /<ol start="3"><li><p>i<\/p><\/li><\/ol>/);
    // "ts" is a known language, so the block is highlighted (the hljs class is added).
    assert.match(out, /<pre><code class="hljs language-ts" data-language="ts">a &lt; b<\/code><\/pre>/);
    assert.match(out, /<hr\/>/);
  });

  it("escapes HTML in text, in code blocks, and in alt text", () => {
    const out = html(
      doc(
        { type: "paragraph", content: [text('<script>alert("x")</script><img src=x onerror=alert(1)>')] },
        { type: "codeBlock", content: [text("</code></pre><script>alert(2)</script>")] },
        { type: "image", attrs: { assetId: ASSET, alt: '"><script>alert(3)</script>' } },
      ),
    );
    assert.ok(!/<script/i.test(out), out);
    assert.ok(!/<img src=x/i.test(out), "injected <img> must not become an element");
    assert.match(out, /&lt;script&gt;/);
    assert.match(out, /&lt;img src=x onerror=alert\(1\)&gt;/);
  });

  it("renders images as responsive pictures with the delivery URLs, and omits unknown assets", () => {
    const out = html(
      doc({ type: "image", attrs: { assetId: ASSET, alt: "Alt" } }, { type: "image", attrs: { assetId: "99999999-2222-4333-8444-555555555555" } }),
    );
    assert.match(out, /<figure><picture><source type="image\/avif" srcSet="\/assets\/a\/medium\/image\.avif"\/><source type="image\/webp"/);
    assert.match(out, /<img src="\/assets\/a\/medium\/image\.webp" alt="Alt" loading="lazy" decoding="async" width="960" height="540"\/>/);
    assert.equal((out.match(/<figure>/g) ?? []).length, 1);
  });

  it("never emits event handlers, style attributes, or javascript: URLs even for hand-built documents", () => {
    // Bypass validateDocument to prove the renderer is safe on its own for the shapes it understands.
    const hostile = {
      version: 1,
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { onclick: "alert(1)", style: "x" },
          content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)", onclick: "x" } }] }],
        },
        { type: "script", content: [{ type: "text", text: "alert(1)" }] },
      ],
    } as unknown as Document;
    const out = renderToStaticMarkup(renderDocument(hostile, { resolveImage }));
    assert.ok(!/onclick|style=|<script/i.test(out), out);
  });
});

const ALLOWED_NODES = [
  "doc",
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "hardBreak",
  "image",
  "text",
  "table",
  "tableRow",
  "tableHeader",
  "tableCell",
  "callout",
  "embed",
  "video",
  "attachment",
  "block",
  "reusableBlock",
];

describe("Tiptap schema agrees with the allow-list", () => {
  const schema = getSchema(createExtensions());

  it("every node and mark the validator allows exists in the editor schema", () => {
    for (const n of ALLOWED_NODES) {
      assert.ok(schema.nodes[n], `node ${n}`);
    }
    for (const m of ["bold", "italic", "strike", "underline", "code", "link"]) assert.ok(schema.marks[m], `mark ${m}`);
  });

  it("the editor schema has no node or mark outside the allow-list (so the editor cannot produce unvalidatable content)", () => {
    const allowedNodes = new Set(ALLOWED_NODES);
    const allowedMarks = new Set(["bold", "italic", "strike", "underline", "code", "link"]);
    for (const name of Object.keys(schema.nodes)) assert.ok(allowedNodes.has(name), `unexpected editor node: ${name}`);
    for (const name of Object.keys(schema.marks)) assert.ok(allowedMarks.has(name), `unexpected editor mark: ${name}`);
  });

  it("a document accepted by the validator is a valid ProseMirror document for the editor", () => {
    const r = validateDocument(
      doc(
        { type: "heading", attrs: { level: 3 }, content: [text("T")] },
        { type: "paragraph", content: [text("a", [{ type: "bold" }, { type: "link", attrs: { href: "https://a.co" } }]), { type: "hardBreak" }, text("b")] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [text("x")] }] }] },
        { type: "blockquote", content: [{ type: "paragraph", content: [text("q")] }] },
        { type: "codeBlock", attrs: { language: "js" }, content: [text("1")] },
        { type: "horizontalRule" },
        { type: "image", attrs: { assetId: ASSET, alt: "a" } },
      ),
    );
    assert.ok(r.ok);
    const { version: _v, ...pm } = r.value;
    schema.nodeFromJSON(pm).check();
  });
});

describe("renderDocument resolveHref", () => {
  it("maps site-relative links and refuses unsafe results", () => {
    const r = validateDocument(
      doc({
        type: "paragraph",
        content: [text("about", [{ type: "link", attrs: { href: "/about" } }]), text(" ext", [{ type: "link", attrs: { href: "https://example.com/" } }])],
      }),
    );
    assert.ok(r.ok);
    const mapped = renderToStaticMarkup(renderDocument(r.value, { resolveImage, resolveHref: (h) => (h.startsWith("/") ? `/s/o/s${h}` : h) }));
    assert.match(mapped, /href="\/s\/o\/s\/about"/);
    assert.match(mapped, /href="https:\/\/example.com\/"/);
    const unsafe = renderToStaticMarkup(renderDocument(r.value, { resolveImage, resolveHref: () => "javascript:alert(1)" }));
    assert.match(unsafe, /href="\/about"/);
    assert.doesNotMatch(unsafe, /javascript:/);
  });
});
