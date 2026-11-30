import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getSchema } from "@tiptap/core";
import { documentToMarkdown, isSafeHref, markdownToDocument, renderDocument, validateDocument, type DocNode, type Document } from "../src/index.ts";
import { createExtensions } from "../src/extensions.ts";

const schema = getSchema(createExtensions());
const A = "11111111-2222-4333-8444-555555555555";

/** The converted document must also be a valid editor document. */
const md2doc = (md: string): Document => {
  const d = markdownToDocument(md);
  const { version: _v, ...pm } = d;
  schema.nodeFromJSON(pm).check();
  return d;
};
const roundTrip = (md: string) => {
  const d1 = md2doc(md);
  const md2 = documentToMarkdown(d1);
  const d2 = md2doc(md2);
  assert.deepEqual(d2, d1, `markdown after export:\n${md2}`);
  return { d1, md2 };
};
const types = (d: Document) => d.content.map((n) => n.type);
const allText = (n: DocNode | Document): string => ("text" in n && n.text ? n.text : "") + (n.content ?? []).map((c) => allText(c)).join("");

const SAMPLE = `# Title

Intro with **bold**, *italic*, ~~gone~~, \`code\`, a [link](https://example.com/a?b=1) and **[bold link](/about)**.
Second line of the same paragraph.

Line one  
line two after a hard break

## Lists

- one
- two
  - nested *em*
  - nested two
- three

3. third
4. fourth

> A quote
>
> with two paragraphs

> [!NOTE]
> Notes are **info** callouts.

> [!WARNING]
> Careful.

> [!CAUTION]
> Danger zone.

\`\`\`ts
const a: number = 1;
\`\`\`

---

| Name | Value |
| --- | --- |
| a | 1 |
| *b* | \`2\` |

https://www.youtube.com/watch?v=dQw4w9WgXcQ

https://vimeo.com/76979871

Special characters: 2 * 3 = 6, a_b_c, [brackets], a < b > c, back\\slash, pipe | and 100% & more.
`;

describe("markdownToDocument", () => {
  it("converts representative GFM to the document format", () => {
    const d = md2doc(SAMPLE);
    assert.deepEqual(types(d), [
      "heading",
      "paragraph",
      "paragraph",
      "heading",
      "bulletList",
      "orderedList",
      "blockquote",
      "callout",
      "callout",
      "callout",
      "codeBlock",
      "horizontalRule",
      "table",
      "embed",
      "embed",
      "paragraph",
    ]);
    const intro = d.content[1]!.content!;
    assert.deepEqual(intro.find((n) => n.text === "bold")!.marks, [{ type: "bold" }]);
    assert.deepEqual(intro.find((n) => n.text === "gone")!.marks, [{ type: "strike" }]);
    assert.deepEqual(intro.find((n) => n.text === "bold link")!.marks, [{ type: "link", attrs: { href: "/about" } }, { type: "bold" }]);
    assert.ok(intro.some((n) => n.text?.includes("paragraph. Second line")) || allText(d.content[1]!).includes("Second line"));
    assert.ok(d.content[2]!.content!.some((n) => n.type === "hardBreak"));
    assert.deepEqual(d.content[5]!.attrs, { start: 3 });
    assert.deepEqual(
      d.content.slice(7, 10).map((n) => n.attrs!.tone),
      ["info", "warning", "danger"],
    );
    assert.equal(allText(d.content[7]!), "Notes are info callouts.");
    assert.deepEqual(d.content[10]!.attrs, { language: "ts" });
    const table = d.content[12]!;
    assert.deepEqual(
      table.content!.map((r) => r.content!.map((c) => c.type)),
      [
        ["tableHeader", "tableHeader"],
        ["tableCell", "tableCell"],
        ["tableCell", "tableCell"],
      ],
    );
    assert.deepEqual(d.content[13]!.attrs, { provider: "youtube", videoId: "dQw4w9WgXcQ", title: "" });
    assert.deepEqual(d.content[14]!.attrs, { provider: "vimeo", videoId: "76979871", title: "" });
    assert.equal(allText(d.content[15]!), "Special characters: 2 * 3 = 6, a_b_c, [brackets], a < b > c, back\\slash, pipe | and 100% & more.");
  });

  it("maps every GitHub alert type", () => {
    for (const [alert, tone] of [
      ["NOTE", "info"],
      ["TIP", "info"],
      ["IMPORTANT", "info"],
      ["WARNING", "warning"],
      ["CAUTION", "danger"],
    ]) {
      const d = md2doc(`> [!${alert}]\n> Body`);
      assert.deepEqual(d.content[0], { type: "callout", attrs: { tone }, content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }] });
    }
    assert.equal(md2doc("> [!NOTE] same line").content[0]!.type, "blockquote");
    assert.equal(md2doc("- > [!NOTE]\n  > nested").content[0]!.content![0]!.content![1]!.type, "blockquote", "alerts are top level only");
  });

  it("keeps tables and embeds top level only", () => {
    const d = md2doc("> | a | b |\n> | - | - |\n> | 1 | 2 |\n\n- https://youtu.be/dQw4w9WgXcQ");
    assert.deepEqual(
      d.content[0]!.content!.map((n) => n.type),
      ["paragraph", "paragraph"],
    );
    assert.equal(allText(d.content[0]!), "a | b1 | 2");
    assert.equal(d.content[1]!.content![0]!.content![0]!.content![0]!.marks![0]!.type, "link");
  });

  it("converts images to links (they cannot reference assets) and drops unsafe ones", () => {
    const d = md2doc("![A cat](https://example.com/cat.png)\n\n![x](javascript:alert(1))\n\n![](/rel.png)");
    assert.deepEqual(d.content, [
      { type: "paragraph", content: [{ type: "text", text: "A cat", marks: [{ type: "link", attrs: { href: "https://example.com/cat.png" } }] }] },
      { type: "paragraph", content: [{ type: "text", text: "/rel.png", marks: [{ type: "link", attrs: { href: "/rel.png" } }] }] },
    ]);
    assert.equal(md2doc(`![x](nexus-asset:${A})`).content[0]!.type, "paragraph", "asset references are not imported");
  });

  it("returns an empty document for empty input and throws for oversized input", () => {
    assert.deepEqual(md2doc(""), { version: 1, type: "doc", content: [{ type: "paragraph" }] });
    assert.throws(() => markdownToDocument("x".repeat(1_000_001)), /exceeds/);
    assert.throws(() => markdownToDocument(`${"> ".repeat(40)}deep`), /valid document/);
  });
});

describe("Markdown round trip", () => {
  it("markdown → doc → markdown → doc is stable for representative content", () => {
    const { md2 } = roundTrip(SAMPLE);
    assert.match(md2, /^# Title\n/);
    assert.match(md2, /> \[!WARNING\]\n> Careful\./);
    assert.match(md2, /\| Name \| Value \|\n\| --- \| --- \|/);
    assert.match(md2, /^https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ$/m);
    assert.match(md2, /^3\. third\n4\. fourth$/m);
  });

  for (const md of [
    "plain **bold *both*** and *it* end",
    "**a**, *b*, ~~c~~ and `d`",
    "Text with a URL-like www.example.com and https://example.com and a@b.co that must stay plain",
    "# not a heading\n\n1. real\n\n\\- not a list\n\n1\\. not ordered",
    "Entities &amp; &lt;b&gt; and &#169; stay literal text",
    "- a\n- b\n\n<!-- -->\n\n- c",
    "1. one\n\n   para in item\n2. two",
    "> quote\n> > nested",
    "````md\n```\ninner fence\n```\n````",
    "a `` code with ` tick `` b",
    "line\\\nbreak **in\\\nbold**",
    "| a | b |\n| - | - |\n| x \\| y | `p\\|q` |",
    "> [!TIP]\n> tip\n\n> [!IMPORTANT]\n> important",
  ]) {
    it(`round-trips ${JSON.stringify(md.slice(0, 50))}`, () => {
      roundTrip(md);
    });
  }

  it("keeps URL-looking text and emails plain after a round trip", () => {
    const { d1 } = roundTrip("Visit www.example.com or mail a@b.co");
    const links = d1.content[0]!.content!.filter((n) => n.marks?.some((m) => m.type === "link"));
    assert.equal(links.length, 2, "GFM autolinks on import");
    const d = validateDocument({
      version: 1,
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "plain www.example.com https://x.co a@b.co" }] }],
    });
    assert.ok(d.ok);
    const back = markdownToDocument(documentToMarkdown(d.value));
    assert.deepEqual(back, d.value, "plain text that looks like a URL is escaped on export");
  });
});

describe("documentToMarkdown", () => {
  it("covers every node type", () => {
    const r = validateDocument({
      version: 1,
      type: "doc",
      content: [
        { type: "image", attrs: { assetId: A, alt: "A [cat]" } },
        { type: "video", attrs: { assetId: A, title: "--> x" } },
        { type: "attachment", attrs: { assetId: A, label: "-->" } },
        { type: "block", attrs: { blockType: "hero", data: { evil: "--><script>alert(1)</script>" } } },
        { type: "reusableBlock", attrs: { blockId: A } },
        { type: "callout", attrs: { tone: "success" }, content: [{ type: "paragraph", content: [{ type: "text", text: "ok" }] }] },
        { type: "embed", attrs: { provider: "vimeo", videoId: "76979871" } },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    { type: "paragraph", content: [{ type: "text", text: "a" }] },
                    { type: "paragraph", content: [{ type: "text", text: "b" }] },
                  ],
                },
              ],
            },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "u", marks: [{ type: "underline" }] }] },
      ],
    });
    assert.ok(r.ok, r.ok ? "" : r.errors.join("; "));
    assert.equal(
      documentToMarkdown(r.value),
      [
        `![A \\[cat\\]](nexus-asset:${A})`,
        `<!-- nexus:video assetId=${A} -->`,
        `<!-- nexus:attachment assetId=${A} -->`,
        "<!-- nexus:block blockType=hero -->",
        `<!-- nexus:reusableBlock blockId=${A} -->`,
        "> [!TIP]\n> ok",
        "https://vimeo.com/76979871",
        "| a b |\n| --- |",
        "u",
      ].join("\n\n") + "\n",
    );
  });

  it("media comments are inert when imported again", () => {
    const d = markdownToDocument(`<!-- nexus:video assetId=${A} -->\n\ntext`);
    assert.deepEqual(types(d), ["paragraph"]);
  });
});

const hrefs = (n: DocNode | Document): string[] => [
  ...("marks" in n && n.marks ? n.marks.flatMap((m) => (m.attrs?.href !== undefined ? [m.attrs.href] : [])) : []),
  ...(n.content ?? []).flatMap((c) => hrefs(c)),
];

describe("Markdown XSS", () => {
  const hostile = [
    "<script>alert(1)</script>",
    "Hello <script>alert(1)</script> world",
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
    "[click](javascript:alert(1))",
    "[click](JAVASCRIPT:alert(1))",
    "[click](  javascript:alert(1))",
    "[click](data:text/html;base64,PHNjcmlwdD4=)",
    "[click](vbscript:msgbox(1))",
    "<javascript:alert(1)>",
    "![x](javascript:alert(1))",
    '<iframe src="https://evil.example"></iframe>',
    "<style>body{display:none}</style>",
    "<div onclick=alert(1)>text</div>",
    '[x](https://ok.example "title" onclick="alert(1)")',
    "&lt;script&gt;alert(1)&lt;/script&gt;",
    "```html\n<script>alert(1)</script>\n```",
    "| <script>alert(1)</script> | [x](javascript:alert(1)) |\n| - | - |\n| <img src=x onerror=alert(1)> | ok |",
    "> [!NOTE]\n> <script>alert(1)</script>",
  ];
  for (const md of hostile) {
    it(`never produces unsafe output for ${JSON.stringify(md.slice(0, 40))}`, () => {
      const d = md2doc(md);
      for (const href of hrefs(d)) assert.ok(isSafeHref(href) && !/^(javascript|vbscript|data):/i.test(href), href);
      const unsafe = /<(script|iframe|style|img|object|embed)\b|<div(?! class="nx-table-wrap")|<[^>]*\son\w+=|(href|src)="\s*(javascript|vbscript|data):/i;
      const html = renderToStaticMarkup(renderDocument(d, { resolveImage: () => null }));
      assert.ok(!unsafe.test(html), html);
      const again = markdownToDocument(documentToMarkdown(d));
      for (const href of hrefs(again)) assert.ok(isSafeHref(href), href);
      const html2 = renderToStaticMarkup(renderDocument(again, { resolveImage: () => null }));
      assert.ok(!unsafe.test(html2), html2);
    });
  }
  it("drops the content of raw script blocks but keeps other HTML text", () => {
    assert.deepEqual(types(md2doc("<script>\nalert(1)\n</script>")), ["paragraph"]);
    assert.equal(allText(md2doc("<script>\nalert(1)\n</script>")), "");
    assert.equal(allText(md2doc("<div>kept <b>text</b></div>")), "kept text");
    assert.equal(allText(md2doc("Hello <script>alert(1)</script> world")), "Hello  world");
  });
});
