import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getSchema } from "@tiptap/core";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { formatBytes, renderDocument, validateDocument, type Document, type RenderOptions } from "../src/index.ts";
import { createExtensions, deleteTopLevelBlock, duplicateTopLevelBlock, moveTopLevelBlock } from "../src/extensions.ts";

const A = "11111111-2222-4333-8444-555555555555";
const B = "22222222-2222-4333-8444-555555555555";
const R = "33333333-2222-4333-8444-555555555555";
const doc = (...content: unknown[]) => ({ version: 1, type: "doc", content });
const text = (t: string, marks?: unknown[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: "paragraph", content });

const options: RenderOptions = {
  resolveImage: (id) => (id === A ? { src: "/img/a.webp" } : null),
  resolveVideo: (id) => (id === A ? { src: "/v/a.mp4", type: "video/mp4", poster: "/v/a.jpg", width: 1280, height: 720 } : null),
  resolveFile: (id) => (id === A ? { href: "/files/a.pdf", name: "a.pdf", sizeBytes: 1536, mimeType: "application/pdf" } : null),
  renderBlock: (type, data, key) => createElement("section", { key, "data-type": type }, String(data.title ?? "")),
  resolveReusableBlock: (id) => (id === R ? { blockType: "cta", data: { title: "Shared" } } : null),
};

const html = (input: unknown, opts: RenderOptions = options): string => {
  const r = validateDocument(input);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("; "));
  return renderToStaticMarkup(renderDocument(r.value, opts));
};
const cell = (type: string, t: string, attrs?: unknown) => ({ type, ...(attrs ? { attrs } : {}), content: [p(text(t))] });

describe("renderDocument: new nodes", () => {
  it("renders tables with a scroll wrapper, tbody, header scope and spans", () => {
    const out = html(
      doc({
        type: "table",
        content: [
          { type: "tableRow", content: [cell("tableHeader", "H1"), cell("tableHeader", "H2")] },
          { type: "tableRow", content: [cell("tableCell", "a", { colspan: 2, rowspan: 3 })] },
        ],
      }),
    );
    assert.equal(
      out,
      '<div class="nx-table-wrap"><table><tbody><tr><th scope="col"><p>H1</p></th><th scope="col"><p>H2</p></th></tr><tr><td colSpan="2" rowSpan="3"><p>a</p></td></tr></tbody></table></div>',
    );
  });

  it("renders callouts with tone class and note role", () => {
    assert.equal(
      html(doc({ type: "callout", attrs: { tone: "warning" }, content: [p(text("Careful"))] })),
      '<aside class="nx-callout nx-callout-warning" role="note"><p>Careful</p></aside>',
    );
  });

  it("renders privacy-friendly sandboxed embeds", () => {
    const out = html(
      doc(
        { type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ", title: 'Song "1"' } },
        { type: "embed", attrs: { provider: "vimeo", videoId: "76979871" } },
      ),
    );
    assert.match(out, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ" title="Song &quot;1&quot;"/);
    assert.match(out, /src="https:\/\/player\.vimeo\.com\/video\/76979871\?dnt=1" title="Vimeo video"/);
    assert.match(
      out,
      /loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"/,
    );
    assert.match(out, /<div class="nx-embed nx-embed-youtube"><div class="nx-embed-ratio"><iframe/);
  });

  it("renders videos with metadata preload, captions track and title; omits unresolved", () => {
    const out = html(doc({ type: "video", attrs: { assetId: A, title: "Intro" } }, { type: "video", attrs: { assetId: B } }));
    assert.equal(
      out,
      '<figure class="nx-video"><video controls="" preload="metadata" playsInline="" src="/v/a.mp4" poster="/v/a.jpg" width="1280" height="720" aria-label="Intro"><track kind="captions"/></video><figcaption>Intro</figcaption></figure>',
    );
    assert.equal(html(doc({ type: "video", attrs: { assetId: A } }), { resolveImage: () => null }), "");
  });

  it("renders attachments as download links with a readable size; omits unresolved", () => {
    assert.equal(
      html(doc({ type: "attachment", attrs: { assetId: A, label: "Annual report" } })),
      '<p class="nx-attachment"><a href="/files/a.pdf" rel="noopener" download="a.pdf">Annual report<span class="nx-attachment-size"> (1.5 KB)</span></a></p>',
    );
    assert.match(html(doc({ type: "attachment", attrs: { assetId: A } })), />a\.pdf</);
    assert.equal(html(doc({ type: "attachment", attrs: { assetId: B } })), "");
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
    assert.equal(formatBytes(300 * 1024), "300 KB");
  });

  it("renders blocks and reusable blocks through renderBlock; omits them without it", () => {
    const input = doc(
      { type: "block", attrs: { blockType: "hero", data: { title: "<b>Hi</b>" } } },
      { type: "reusableBlock", attrs: { blockId: R } },
      { type: "reusableBlock", attrs: { blockId: A } },
    );
    assert.equal(html(input), '<section data-type="hero">&lt;b&gt;Hi&lt;/b&gt;</section><section data-type="cta">Shared</section>');
    assert.equal(html(input, { resolveImage: () => null }), "");
  });

  it("renders image captions", () => {
    assert.match(
      html(doc({ type: "image", attrs: { assetId: A, alt: "x", caption: "<i>Cap</i>" } })),
      /<figure><img[^>]*\/><figcaption>&lt;i&gt;Cap&lt;\/i&gt;<\/figcaption><\/figure>/,
    );
  });

  it("highlights known languages with only spans and text, and leaves unknown ones plain", () => {
    const out = html(doc({ type: "codeBlock", attrs: { language: "js" }, content: [text('const a = "</code><script>x</script>";')] }));
    assert.match(out, /^<pre><code class="hljs language-js" data-language="js"><span class="hljs-keyword">const<\/span>/);
    assert.ok(!/<script/i.test(out), out);
    assert.ok(out.replace(/<\/?(pre|code|span)[^>]*>/g, "").indexOf("<") === -1, "only pre/code/span elements");
    assert.equal(
      html(doc({ type: "codeBlock", attrs: { language: "notalanguage" }, content: [text("a<b")] })),
      '<pre><code class="language-notalanguage" data-language="notalanguage">a&lt;b</code></pre>',
    );
    assert.equal(html(doc({ type: "codeBlock", content: [text("a<b")] })), "<pre><code>a&lt;b</code></pre>");
  });

  it("is safe on hand-built documents that bypass validation", () => {
    const hostile = {
      version: 1,
      type: "doc",
      content: [
        { type: "embed", attrs: { provider: "youtube", videoId: 'x" onload="alert(1)' } },
        { type: "embed", attrs: { provider: "evil", videoId: "dQw4w9WgXcQ" } },
        { type: "callout", attrs: { tone: '" onclick="x' }, content: [] },
        { type: "block", attrs: { blockType: "<script>", data: {} } },
        { type: "tableCell", attrs: { colspan: '2" onclick="x' }, content: [] },
        { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
        { type: "codeBlock", attrs: { language: '"><script>' }, content: [{ type: "text", text: "x" }] },
      ],
    } as unknown as Document;
    const out = renderToStaticMarkup(renderDocument(hostile, options));
    assert.ok(!/onclick|onload|<script|<iframe|javascript:/i.test(out), out);
    assert.match(out, /nx-callout-info/);
  });

  it("drops unsafe URLs returned by resolvers", () => {
    const evil: RenderOptions = {
      resolveImage: () => null,
      resolveVideo: () => ({ src: "javascript:alert(1)" }),
      resolveFile: () => ({ href: "javascript:alert(1)", name: "x" }),
    };
    assert.equal(html(doc({ type: "video", attrs: { assetId: A } }, { type: "attachment", attrs: { assetId: A } }), evil), "");
    const badPoster: RenderOptions = { resolveImage: () => null, resolveVideo: () => ({ src: "/ok.mp4", poster: "javascript:x" }) };
    assert.ok(!/poster/.test(html(doc({ type: "video", attrs: { assetId: A } }), badPoster)));
  });
});

const everyNode = doc(
  { type: "heading", attrs: { level: 2 }, content: [text("T")] },
  p(text("a", [{ type: "bold" }]), { type: "hardBreak" }, text("b")),
  {
    type: "bulletList",
    content: [{ type: "listItem", content: [p(text("x")), { type: "orderedList", content: [{ type: "listItem", content: [p(text("y"))] }] }] }],
  },
  { type: "blockquote", content: [p(text("q")), { type: "image", attrs: { assetId: A } }] },
  { type: "codeBlock", attrs: { language: "ts" }, content: [text("1")] },
  { type: "horizontalRule" },
  { type: "image", attrs: { assetId: A, alt: "a", caption: "c" } },
  {
    type: "table",
    content: [
      { type: "tableRow", content: [cell("tableHeader", "h")] },
      { type: "tableRow", content: [cell("tableCell", "c", { colspan: 1, rowspan: 1, colwidth: [120] })] },
    ],
  },
  { type: "callout", attrs: { tone: "danger" }, content: [p(text("c")), { type: "bulletList", content: [{ type: "listItem", content: [p(text("i"))] }] }] },
  { type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ", title: "t" } },
  { type: "video", attrs: { assetId: A, title: "v" } },
  { type: "attachment", attrs: { assetId: B, label: "f" } },
  { type: "block", attrs: { blockType: "hero", data: { title: "x", items: [1, 2] } } },
  { type: "reusableBlock", attrs: { blockId: R } },
);

describe("Tiptap schema agrees with the validator for the new nodes", () => {
  const schema = getSchema(createExtensions());

  it("a document using every node type is valid for both, and editor JSON validates back to the same document", () => {
    const r = validateDocument(everyNode);
    assert.ok(r.ok, r.ok ? "" : r.errors.join("; "));
    const { version: _v, ...pm } = r.value;
    const node = schema.nodeFromJSON(pm);
    node.check();
    const back = validateDocument({ version: 1, ...node.toJSON() });
    assert.ok(back.ok, back.ok ? "" : back.errors.join("; "));
    assert.deepEqual(back.value, r.value);
  });

  it("the editor rejects the same nesting the validator rejects", () => {
    const nested = [
      { type: "blockquote", content: [{ type: "table", content: [{ type: "tableRow", content: [cell("tableCell", "x")] }] }] },
      { type: "callout", content: [{ type: "callout", content: [p(text("x"))] }] },
      {
        type: "bulletList",
        content: [{ type: "listItem", content: [p(text("x")), { type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ" } }] }],
      },
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "callout", content: [p(text("x"))] }] }] }] },
    ];
    for (const n of nested) {
      assert.equal(validateDocument(doc(n)).ok, false, JSON.stringify(n));
      assert.throws(() => schema.nodeFromJSON({ type: "doc", content: [n] }).check(), RangeError, JSON.stringify(n));
    }
  });

  it("table cells have no alignment attribute, and createExtensions has no duplicate extensions", () => {
    assert.deepEqual(Object.keys(schema.nodes.tableCell!.spec.attrs ?? {}).sort(), ["colspan", "colwidth", "rowspan"]);
    const names = createExtensions().map((e) => e.name);
    assert.equal(new Set(names).size, names.length, names.join(","));
    assert.ok(names.includes("dropCursor") && names.includes("placeholder") && names.includes("characterCount"));
    assert.ok(!names.includes("starterKit"));
  });

  it("the extend hook can replace extensions by name", () => {
    const seen: string[] = [];
    const exts = createExtensions({ extend: (name, ext) => (seen.push(name), ext) });
    assert.equal(seen.length, exts.length);
    for (const n of ["image", "video", "attachment", "embed", "block", "reusableBlock", "callout"]) assert.ok(seen.includes(n), n);
  });
});

describe("block actions", () => {
  const schema = getSchema(createExtensions());
  const make = () =>
    EditorState.create({ schema, doc: schema.nodeFromJSON({ type: "doc", content: [p(text("one")), p(text("two")), { type: "horizontalRule" }] }) });
  const texts = (s: EditorState) => s.doc.content.content.map((n) => n.textContent || n.type.name);

  it("moves the block containing the selection up and down and keeps the selection in it", () => {
    let s = make();
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 7))); // inside "two"
    let tr = s.tr;
    assert.ok(moveTopLevelBlock(tr, -1));
    s = s.apply(tr);
    assert.deepEqual(texts(s), ["two", "one", "horizontalRule"]);
    assert.equal(s.selection.$from.parent.textContent, "two");
    assert.equal(moveTopLevelBlock(s.tr, -1, false), false, "cannot move the first block up");
    tr = s.tr;
    assert.ok(moveTopLevelBlock(tr, 1));
    s = s.apply(tr);
    assert.deepEqual(texts(s), ["one", "two", "horizontalRule"]);
  });

  it("moves a selected atom", () => {
    let s = make();
    const hrPos = s.doc.content.size - 1;
    s = s.apply(s.tr.setSelection(NodeSelection.create(s.doc, hrPos)));
    const tr = s.tr;
    assert.ok(moveTopLevelBlock(tr, -1));
    s = s.apply(tr);
    assert.deepEqual(texts(s), ["one", "horizontalRule", "two"]);
    assert.ok(s.selection instanceof NodeSelection && s.selection.node.type.name === "horizontalRule");
    const last = make();
    assert.equal(moveTopLevelBlock(last.tr.setSelection(NodeSelection.create(last.doc, hrPos)), 1, false), false, "cannot move the last block down");
  });

  it("duplicates and deletes blocks", () => {
    let s = make();
    let tr = s.tr;
    assert.ok(duplicateTopLevelBlock(tr));
    s = s.apply(tr);
    assert.deepEqual(texts(s), ["one", "one", "two", "horizontalRule"]);
    tr = s.tr;
    assert.ok(deleteTopLevelBlock(tr));
    s = s.apply(tr);
    assert.deepEqual(texts(s), ["one", "two", "horizontalRule"]);
    const single = EditorState.create({ schema, doc: schema.nodeFromJSON({ type: "doc", content: [p(text("only"))] }) });
    tr = single.tr;
    assert.ok(deleteTopLevelBlock(tr));
    assert.equal(tr.doc.childCount, 1);
    assert.equal(tr.doc.textContent, "");
    tr.doc.check();
  });
});
