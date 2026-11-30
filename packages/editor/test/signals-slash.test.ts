import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyDocument, extractSeoSignals, validateDocument } from "../src/index.ts";
import { filterSlashItems, SLASH_ITEMS, createSlashCommand, type SlashRequestKind } from "../src/tiptap.ts";

const A = "11111111-2222-4333-8444-555555555555";
const t = (text: string, marks?: unknown[]) => ({ type: "text", text, ...(marks ? { marks } : {}) });
const link = (href: string) => [{ type: "link", attrs: { href } }];

describe("extractSeoSignals", () => {
  it("collects text, headings, images, links, embeds and videos", () => {
    const r = validateDocument({
      version: 1,
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [t("Main "), t("title", [{ type: "bold" }])] },
        {
          type: "paragraph",
          content: [t("Read "), t("the ", link("/docs")), t("docs", [...link("/docs"), { type: "bold" }]), t(" or "), t("this", link("https://a.co")), t(".")],
        },
        { type: "image", attrs: { assetId: A, alt: "A cat" } },
        { type: "image", attrs: { assetId: A, alt: "  " } },
        { type: "callout", content: [{ type: "heading", attrs: { level: 3 }, content: [t("In callout")] }] },
        {
          type: "table",
          content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [t("cell", link("/cell"))] }] }] }],
        },
        { type: "embed", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ" } },
        { type: "video", attrs: { assetId: A } },
        { type: "video", attrs: { assetId: A } },
      ],
    });
    assert.ok(r.ok);
    const s = extractSeoSignals(r.value);
    assert.deepEqual(s.headings, [
      { level: 1, text: "Main title" },
      { level: 3, text: "In callout" },
    ]);
    assert.deepEqual(s.images, [
      { assetId: A, alt: "A cat" },
      { assetId: A, alt: null },
    ]);
    assert.deepEqual(s.links, [
      { href: "/docs", text: "the docs" },
      { href: "https://a.co", text: "this" },
      { href: "/cell", text: "cell" },
    ]);
    assert.equal(s.embeds, 1);
    assert.equal(s.videos, 2);
    assert.equal(s.text, "Main title\nRead the docs or this.\nIn callout\ncell");
    assert.equal(s.wordCount, 10);
  });
  it("handles the empty document", () => {
    assert.deepEqual(extractSeoSignals(emptyDocument()), { text: "", wordCount: 0, headings: [], images: [], links: [], embeds: 0, videos: 0 });
  });
});

describe("slash commands", () => {
  it("filters case-insensitively on title and keywords, title prefixes first", () => {
    assert.equal(filterSlashItems("").length, SLASH_ITEMS.length);
    assert.deepEqual(
      filterSlashItems("TABLE").map((i) => i.id),
      ["table"],
    );
    assert.deepEqual(
      filterSlashItems("youtube").map((i) => i.id),
      ["embed"],
    );
    assert.deepEqual(
      filterSlashItems("h2").map((i) => i.id),
      ["heading2"],
    );
    const callouts = filterSlashItems("callout").map((i) => i.id);
    assert.deepEqual(callouts, ["calloutInfo", "calloutSuccess", "calloutWarning", "calloutDanger"]);
    assert.equal(filterSlashItems("Head")[0]!.id, "heading2");
    assert.deepEqual(filterSlashItems("zzz-nothing"), []);
  });
  it("has unique ids and every item is in a group", () => {
    const ids = SLASH_ITEMS.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const i of SLASH_ITEMS) assert.ok(i.title && i.description && i.group);
  });
  it("items needing input call onRequest instead of inserting", () => {
    const calls: string[] = [];
    const editor = {
      chain: () => {
        const c = { focus: () => c, deleteRange: (r: unknown) => (calls.push(`delete ${JSON.stringify(r)}`), c), run: () => true };
        return c;
      },
    };
    const requested: SlashRequestKind[] = [];
    for (const id of ["image", "video", "attachment", "embed", "block", "reusableBlock"]) {
      SLASH_ITEMS.find((i) => i.id === id)!.run(
        editor as never,
        { from: 3, to: 8 },
        { onRequest: (kind, range) => (requested.push(kind), assert.deepEqual(range, { from: 3, to: 3 })) },
      );
    }
    assert.deepEqual(requested, ["image", "video", "attachment", "embed", "block", "reusableBlock"]);
    assert.equal(calls.length, 6);
  });
  it("createSlashCommand returns a Tiptap extension", () => {
    const ext = createSlashCommand({ onRequest: () => {} });
    assert.equal(ext.name, "slashCommand");
  });
});
