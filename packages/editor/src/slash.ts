import { Extension, type Editor, type Range } from "@tiptap/core";
import Suggestion, { type SuggestionOptions } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import type { CalloutTone } from "./document.ts";

/** Insertions that need input from the user (an asset picker, a URL, block settings). */
export type SlashRequestKind = "image" | "video" | "attachment" | "embed" | "block" | "reusableBlock";

export interface SlashContext {
  /** Called instead of inserting directly for items that need input. The `/query` text is already removed. */
  onRequest: (kind: SlashRequestKind, range: Range) => void;
}

export interface SlashItem {
  id: string;
  title: string;
  description: string;
  keywords: readonly string[];
  group: "Text" | "Lists" | "Blocks" | "Media" | "Advanced";
  run: (editor: Editor, range: Range, context: SlashContext) => void;
}

const chain = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range);
const request = (kind: SlashRequestKind) => (editor: Editor, range: Range, ctx: SlashContext) => {
  editor.chain().focus().deleteRange(range).run();
  ctx.onRequest(kind, { from: range.from, to: range.from });
};
const callout = (tone: CalloutTone) => (editor: Editor, range: Range) => {
  chain(editor, range).setCallout({ tone }).run();
};

export const SLASH_ITEMS: readonly SlashItem[] = [
  {
    id: "paragraph",
    title: "Text",
    description: "Plain paragraph",
    keywords: ["paragraph", "p", "body"],
    group: "Text",
    run: (e, r) => void chain(e, r).setParagraph().run(),
  },
  {
    id: "heading2",
    title: "Heading 2",
    description: "Section heading",
    keywords: ["h2", "title", "subtitle"],
    group: "Text",
    run: (e, r) => void chain(e, r).setHeading({ level: 2 }).run(),
  },
  {
    id: "heading3",
    title: "Heading 3",
    description: "Subsection heading",
    keywords: ["h3", "subheading"],
    group: "Text",
    run: (e, r) => void chain(e, r).setHeading({ level: 3 }).run(),
  },
  {
    id: "heading4",
    title: "Heading 4",
    description: "Small heading",
    keywords: ["h4"],
    group: "Text",
    run: (e, r) => void chain(e, r).setHeading({ level: 4 }).run(),
  },
  {
    id: "quote",
    title: "Quote",
    description: "Block quotation",
    keywords: ["blockquote", "citation"],
    group: "Text",
    run: (e, r) => void chain(e, r).setBlockquote().run(),
  },
  {
    id: "code",
    title: "Code block",
    description: "Code with syntax highlighting",
    keywords: ["code", "pre", "snippet", "syntax"],
    group: "Text",
    run: (e, r) => void chain(e, r).setCodeBlock().run(),
  },
  {
    id: "bulletList",
    title: "Bulleted list",
    description: "Unordered list",
    keywords: ["ul", "bullet", "unordered"],
    group: "Lists",
    run: (e, r) => void chain(e, r).toggleBulletList().run(),
  },
  {
    id: "orderedList",
    title: "Numbered list",
    description: "Ordered list",
    keywords: ["ol", "ordered", "number"],
    group: "Lists",
    run: (e, r) => void chain(e, r).toggleOrderedList().run(),
  },
  {
    id: "divider",
    title: "Divider",
    description: "Horizontal rule",
    keywords: ["hr", "rule", "separator", "line"],
    group: "Blocks",
    run: (e, r) => void chain(e, r).setHorizontalRule().run(),
  },
  {
    id: "table",
    title: "Table",
    description: "3 × 3 table with a header row",
    keywords: ["grid", "rows", "columns"],
    group: "Blocks",
    run: (e, r) => void chain(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "calloutInfo",
    title: "Info callout",
    description: "Highlighted note",
    keywords: ["callout", "note", "info", "aside"],
    group: "Blocks",
    run: callout("info"),
  },
  {
    id: "calloutSuccess",
    title: "Success callout",
    description: "Positive note or tip",
    keywords: ["callout", "tip", "success"],
    group: "Blocks",
    run: callout("success"),
  },
  {
    id: "calloutWarning",
    title: "Warning callout",
    description: "Something to watch out for",
    keywords: ["callout", "warning", "caution"],
    group: "Blocks",
    run: callout("warning"),
  },
  {
    id: "calloutDanger",
    title: "Danger callout",
    description: "Critical warning",
    keywords: ["callout", "danger", "error", "alert"],
    group: "Blocks",
    run: callout("danger"),
  },
  {
    id: "image",
    title: "Image",
    description: "Image from the media library",
    keywords: ["picture", "photo", "img", "media"],
    group: "Media",
    run: request("image"),
  },
  { id: "video", title: "Video", description: "Uploaded video", keywords: ["movie", "clip", "mp4", "media"], group: "Media", run: request("video") },
  {
    id: "attachment",
    title: "File",
    description: "Downloadable file",
    keywords: ["attachment", "download", "pdf", "document"],
    group: "Media",
    run: request("attachment"),
  },
  {
    id: "embed",
    title: "Embed video",
    description: "YouTube or Vimeo",
    keywords: ["youtube", "vimeo", "embed", "iframe"],
    group: "Media",
    run: request("embed"),
  },
  {
    id: "block",
    title: "Custom block",
    description: "Insert a block from the block library",
    keywords: ["component", "widget", "custom"],
    group: "Advanced",
    run: request("block"),
  },
  {
    id: "reusableBlock",
    title: "Reusable block",
    description: "Insert a shared, reusable block",
    keywords: ["shared", "global", "synced", "snippet"],
    group: "Advanced",
    run: request("reusableBlock"),
  },
];

/** Case-insensitive match of `query` against item titles and keywords; title-prefix matches first. */
export function filterSlashItems(query: string, items: readonly SlashItem[] = SLASH_ITEMS): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...items];
  const matches = items.filter((i) => i.title.toLowerCase().includes(q) || i.keywords.some((k) => k.toLowerCase().includes(q)));
  const prefix = (i: SlashItem) => (i.title.toLowerCase().startsWith(q) ? 0 : 1);
  return matches.sort((a, b) => prefix(a) - prefix(b));
}

export interface SlashCommandOptions extends SlashContext {
  /** Popup renderer, passed through to @tiptap/suggestion. The host app renders the menu. */
  render?: SuggestionOptions<SlashItem, SlashItem>["render"];
  items?: readonly SlashItem[];
}

export const slashPluginKey = new PluginKey("nexusSlashCommand");

/** The "/" command menu: a Suggestion plugin that lists `SLASH_ITEMS` and runs the chosen one. */
export function createSlashCommand(options: SlashCommandOptions): Extension {
  const items = options.items ?? SLASH_ITEMS;
  return Extension.create({
    name: "slashCommand",
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          pluginKey: slashPluginKey,
          char: "/",
          startOfLine: false,
          allowSpaces: false,
          items: ({ query }) => filterSlashItems(query, items),
          command: ({ editor, range, props }) => props.run(editor, range, { onRequest: options.onRequest }),
          ...(options.render ? { render: options.render } : {}),
        }),
      ];
    },
  });
}
