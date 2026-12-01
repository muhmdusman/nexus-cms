import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractAssetIds, extractReusableBlockIds, LIMITS, sanitizeBlockData, validateDocument, type ValidateOptions } from "../src/index.ts";

const A = "11111111-2222-4333-8444-555555555555";
const B = "22222222-2222-4333-8444-555555555555";
const doc = (...content: unknown[]) => ({ version: 1, type: "doc", content });
const text = (t: string) => ({ type: "text", text: t });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const cell = (type: "tableCell" | "tableHeader", attrs?: unknown, ...content: unknown[]) => ({
  type,
  ...(attrs ? { attrs } : {}),
  content: content.length ? content : [p(text("x"))],
});
const table = (...rows: unknown[][]) => ({ type: "table", content: rows.map((r) => ({ type: "tableRow", content: r })) });

const ok = (input: unknown, options?: ValidateOptions) => {
  const r = validateDocument(input, options);
  assert.ok(r.ok, r.ok ? "" : r.errors.join("; "));
  return r.value;
};
const bad = (input: unknown, re?: RegExp, options?: ValidateOptions) => {
  const r = validateDocument(input, options);
  assert.ok(!r.ok, `expected rejection: ${JSON.stringify(input).slice(0, 200)}`);
  if (re) assert.match(r.errors.join("; "), re);
};

describe("tables", () => {
  it("accepts header and body cells and normalizes cell attrs", () => {
    const v = ok(
      doc(
        table(
          [cell("tableHeader"), cell("tableHeader", { colspan: 2, style: "x", onclick: "y" })],
          [cell("tableCell", { rowspan: 3, colwidth: [100] }), cell("tableCell"), cell("tableCell")],
        ),
      ),
    );
    const rows = v.content[0]!.content!;
    assert.deepEqual(rows[0]!.content![1]!.attrs, { colspan: 2, rowspan: 1, colwidth: null });
    assert.deepEqual(rows[1]!.content![0]!.attrs, { colspan: 1, rowspan: 3, colwidth: [100] });
  });
  it("rejects bad spans and widths", () => {
    for (const attrs of [
      { colspan: 0 },
      { colspan: 21 },
      { rowspan: 1.5 },
      { rowspan: "2" },
      { colwidth: ["10"] },
      { colwidth: [-1] },
      { colwidth: "100" },
      { colwidth: Array(21).fill(10) },
    ]) {
      bad(doc(table([cell("tableCell", attrs)])), /attrs/);
    }
  });
  it("enforces structure: rows in tables, cells in rows, blocks in cells, text only via paragraphs", () => {
    bad(doc({ type: "table", content: [] }), /at least one row/);
    bad(doc({ type: "table", content: [{ type: "tableRow", content: [] }] }), /at least one cell/);
    bad(doc(table([{ type: "tableCell", content: [] }])), /at least one block/);
    bad(doc(table([{ type: "tableCell", content: [text("loose")] }])), /not allowed/);
    bad(doc(table([{ type: "tableCell", content: [{ type: "hardBreak" }] }])), /not allowed/);
    bad(doc({ type: "table", content: [cell("tableCell")] }), /not allowed/);
    bad(doc({ type: "tableRow", content: [cell("tableCell")] }), /not allowed/);
    bad(doc(cell("tableCell")), /not allowed/);
    bad(doc(p({ type: "table" })), /not allowed/);
  });
  it("tables and callouts are top level only (no nesting in cells, lists, quotes or callouts)", () => {
    bad(doc(table([cell("tableCell", undefined, table([cell("tableCell")]))])), /not allowed/);
    bad(doc({ type: "blockquote", content: [table([cell("tableCell")])] }), /not allowed/);
    bad(doc({ type: "bulletList", content: [{ type: "listItem", content: [{ type: "callout", content: [p(text("x"))] }] }] }), /not allowed/);
    bad(doc({ type: "callout", content: [{ type: "callout", content: [p(text("x"))] }] }), /not allowed/);
    bad(doc(table([cell("tableCell", undefined, { type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ" } })])), /not allowed/);
  });
  it("tables count toward the depth limit", () => {
    let nested: unknown = p(text("deep"));
    for (let i = 0; i < LIMITS.maxDepth; i++) nested = { type: "blockquote", content: [nested] };
    bad(doc(table([cell("tableCell", undefined, nested)])), /nesting deeper/);
  });
});

describe("callout", () => {
  it("defaults the tone to info and keeps allowed tones", () => {
    assert.deepEqual(ok(doc({ type: "callout", content: [p(text("x"))] })).content[0]!.attrs, { tone: "info" });
    for (const tone of ["info", "success", "warning", "danger"])
      assert.equal(ok(doc({ type: "callout", attrs: { tone }, content: [p(text("x"))] })).content[0]!.attrs!.tone, tone);
  });
  it("rejects unknown tones, empty callouts and inline content", () => {
    for (const tone of ["error", "INFO", "info nx-evil", 1, '" onclick="x']) bad(doc({ type: "callout", attrs: { tone }, content: [p(text("x"))] }), /attrs/);
    bad(doc({ type: "callout", content: [] }), /at least one block/);
    bad(doc({ type: "callout", content: [text("x")] }), /not allowed/);
  });
  it("accepts lists, quotes, code and images inside", () => {
    ok(
      doc({
        type: "callout",
        attrs: { tone: "warning" },
        content: [
          p(text("a")),
          { type: "bulletList", content: [{ type: "listItem", content: [p(text("b"))] }] },
          { type: "blockquote", content: [p(text("q"))] },
          { type: "codeBlock", content: [text("c")] },
          { type: "image", attrs: { assetId: A } },
        ],
      }),
    );
  });
});

describe("embed", () => {
  it("accepts YouTube and Vimeo ids", () => {
    assert.deepEqual(ok(doc({ type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ", title: "Song", extra: 1 } })).content[0]!.attrs, {
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
      title: "Song",
    });
    assert.deepEqual(ok(doc({ type: "embed", attrs: { provider: "vimeo", videoId: "76979871" } })).content[0]!.attrs, {
      provider: "vimeo",
      videoId: "76979871",
      title: "",
    });
  });
  it("rejects hostile providers, ids and titles", () => {
    const cases = [
      { provider: "evil", videoId: "dQw4w9WgXcQ" },
      { provider: "YouTube", videoId: "dQw4w9WgXcQ" },
      { provider: "youtube", videoId: "dQw4w9WgXc" },
      { provider: "youtube", videoId: "dQw4w9WgXcQQ" },
      { provider: "youtube", videoId: "../../x/abcd" },
      { provider: "youtube", videoId: 'a"onload="x' },
      { provider: "youtube", videoId: "https://evil" },
      { provider: "vimeo", videoId: "dQw4w9WgXcQ" },
      { provider: "vimeo", videoId: "1234567890123" },
      { provider: "vimeo", videoId: "javascript:1" },
      { provider: "vimeo", videoId: 123 },
      { provider: "youtube", videoId: "dQw4w9WgXcQ", title: "x".repeat(201) },
      { provider: "youtube", videoId: "dQw4w9WgXcQ", title: 5 },
      {},
    ];
    for (const attrs of cases) bad(doc({ type: "embed", attrs }));
    bad(doc({ type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ" }, content: [p(text("x"))] }), /cannot have content/);
    bad(doc(p({ type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ" } })), /not allowed/);
  });
});

describe("video and attachment", () => {
  it("accepts uuid asset ids and normalizes", () => {
    const v = ok(
      doc(
        { type: "video", attrs: { assetId: A.toUpperCase(), title: "Intro", src: "https://evil" } },
        { type: "attachment", attrs: { assetId: B, label: "Report" } },
        { type: "video", attrs: { assetId: B } },
      ),
    );
    assert.deepEqual(v.content[0]!.attrs, { assetId: A, title: "Intro" });
    assert.deepEqual(v.content[1]!.attrs, { assetId: B, label: "Report" });
    assert.deepEqual(v.content[2]!.attrs, { assetId: B, title: null });
    assert.deepEqual(extractAssetIds(v).sort(), [A, B]);
  });
  it("rejects non-uuid ids, URLs, oversize labels and content", () => {
    for (const type of ["video", "attachment"]) {
      for (const assetId of ["https://evil.example/x.mp4", "javascript:alert(1)", "../../etc/passwd", "", 1, null, `${A} `])
        bad(doc({ type, attrs: { assetId } }), /attrs/);
      bad(doc({ type, attrs: { assetId: A }, content: [p(text("x"))] }), /cannot have content/);
    }
    bad(doc({ type: "video", attrs: { assetId: A, title: "x".repeat(201) } }));
    bad(doc({ type: "attachment", attrs: { assetId: A, label: "x".repeat(201) } }));
    bad(doc({ type: "attachment", attrs: { assetId: A, label: {} } }));
  });
});

describe("image caption", () => {
  it("keeps a caption and omits an absent one", () => {
    assert.deepEqual(ok(doc({ type: "image", attrs: { assetId: A, alt: "a", caption: "Cap" } })).content[0]!.attrs, { assetId: A, alt: "a", caption: "Cap" });
    assert.deepEqual(ok(doc({ type: "image", attrs: { assetId: A, caption: null } })).content[0]!.attrs, { assetId: A, alt: null });
  });
  it("rejects oversized or non-string captions", () => {
    bad(doc({ type: "image", attrs: { assetId: A, caption: "x".repeat(301) } }));
    bad(doc({ type: "image", attrs: { assetId: A, caption: ["x"] } }));
  });
});

describe("reusableBlock", () => {
  it("accepts a uuid block id", () => {
    const v = ok(doc({ type: "reusableBlock", attrs: { blockId: A.toUpperCase(), blockType: "x" } }));
    assert.deepEqual(v.content[0]!.attrs, { blockId: A });
    assert.deepEqual(extractReusableBlockIds(v), [A]);
  });
  it("rejects bad ids", () => {
    for (const blockId of ["x", "javascript:alert(1)", 1, null, undefined]) bad(doc({ type: "reusableBlock", attrs: { blockId } }));
  });
});

describe("block", () => {
  const blk = (attrs: unknown) => doc({ type: "block", attrs });
  it("accepts plain JSON data and copies it", () => {
    const data = { title: "Hi", n: 1.5, ok: true, nil: null, list: [1, "a", { b: [] }], nested: { a: { b: { c: { d: {} } } } } };
    const v = ok(blk({ blockType: "hero_banner", data }));
    assert.deepEqual(v.content[0]!.attrs, { blockType: "hero_banner", data });
    assert.notEqual(v.content[0]!.attrs!.data, data);
    assert.deepEqual(ok(blk({ blockType: "cta" })).content[0]!.attrs, { blockType: "cta", data: {} });
  });
  it("rejects bad block types", () => {
    for (const blockType of ["", "a", "Hero", "1hero", "hero-banner", "hero banner", "<script>", "x".repeat(42), 5, null])
      bad(blk({ blockType, data: {} }), /attrs/);
  });
  it("rejects non-JSON and oversized data", () => {
    const deep = { a: { b: { c: { d: { e: { f: {} } } } } } };
    const cases: unknown[] = [
      [],
      "x",
      1,
      null,
      { n: Number.NaN },
      { n: Infinity },
      deep,
      { a: [[[[[[]]]]]] },
      { big: "x".repeat(LIMITS.maxBlockDataSize) },
      { many: Array(LIMITS.maxBlockDataSize + 1).fill(0) },
      { d: new Date() },
      { f: () => 1 },
      { u: undefined },
      { m: new Map() },
    ];
    for (const data of cases) bad(blk({ blockType: "hero", data }), /data/);
  });
  it("rejects prototype pollution keys anywhere in data without polluting Object.prototype", () => {
    for (const json of [
      '{"__proto__":{"polluted":true}}',
      '{"a":{"constructor":{"prototype":{"polluted":true}}}}',
      '{"list":[{"prototype":1}]}',
      '{"constructor":1}',
    ]) {
      bad({ version: 1, type: "doc", content: [{ type: "block", attrs: { blockType: "hero", data: JSON.parse(json) } }] }, /not allowed/);
    }
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });
  it("rejects class instances and objects with a foreign prototype", () => {
    class Evil {
      x = 1;
    }
    bad(blk({ blockType: "hero", data: new Evil() }), /plain object/);
    bad(blk({ blockType: "hero", data: { inner: Object.create({ inherited: 1 }) } }), /data/);
  });
  it("runs validateBlock and replaces data with the validated value", () => {
    const options: ValidateOptions = {
      validateBlock: (type, data) =>
        type === "hero" && typeof (data as { title?: unknown }).title === "string"
          ? { ok: true, value: { title: (data as { title: string }).title.trim() } }
          : { ok: false, error: "title is required" },
    };
    const v = ok(blk({ blockType: "hero", data: { title: "  Hi  ", extra: "<script>" } }), options);
    assert.deepEqual(v.content[0]!.attrs!.data, { title: "Hi" });
    bad(blk({ blockType: "hero", data: {} }), /title is required/, options);
    bad(blk({ blockType: "unknown_type", data: {} }), /title is required/, options);
  });
  it("re-checks the validated value and survives a throwing validator", () => {
    bad(blk({ blockType: "hero", data: {} }), /not allowed/, { validateBlock: () => ({ ok: true, value: JSON.parse('{"__proto__":{"x":1}}') }) });
    bad(blk({ blockType: "hero", data: {} }), /failed/, {
      validateBlock: () => {
        throw new Error("boom");
      },
    });
  });
  it("sanitizeBlockData reports errors as values", () => {
    assert.deepEqual(sanitizeBlockData({ a: [1] }), { ok: true, value: { a: [1] } });
    assert.equal(sanitizeBlockData([]).ok, false);
  });
});

describe("javascript: anywhere", () => {
  it("is never accepted in any new node's attributes", () => {
    const js = "javascript:alert(1)";
    bad(doc({ type: "embed", attrs: { provider: js, videoId: js } }));
    bad(doc({ type: "video", attrs: { assetId: js } }));
    bad(doc({ type: "attachment", attrs: { assetId: js } }));
    bad(doc({ type: "reusableBlock", attrs: { blockId: js } }));
    bad(doc({ type: "block", attrs: { blockType: js } }));
    bad(doc({ type: "callout", attrs: { tone: js }, content: [p(text("x"))] }));
    bad(doc(table([cell("tableCell", undefined, p({ type: "text", text: "x", marks: [{ type: "link", attrs: { href: js } }] }))])), /link URL/);
  });
  it("hardBreak stays inline", () => {
    bad(doc({ type: "hardBreak" }), /not allowed/);
    bad(doc({ type: "callout", content: [{ type: "hardBreak" }] }), /not allowed/);
  });
});
