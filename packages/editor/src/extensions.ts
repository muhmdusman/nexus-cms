import { Extension, getExtensionField, mergeAttributes, Node as TiptapNode, type AnyExtension, type Attributes } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { AllSelection, NodeSelection, Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import { isBlockType, isCalloutTone, isUuid, LIMITS, sanitizeBlockData, type CalloutTone } from "./document.ts";
import { isValidEmbedId, type EmbedProvider } from "./embed.ts";
import { lowlight } from "./highlight.ts";

/**
 * Tiptap extension set for the NEXUS document format.
 *
 * Content expressions are spelled out by node name. They cannot use the "block" group: the custom block
 * node is *named* "block", and ProseMirror resolves a node name before a group name, so "block+" would mean
 * "one or more custom blocks". StarterKit's blockquote and listItem (which use "block") are re-declared below.
 *
 *  - BASE_BLOCKS are allowed anywhere blocks are allowed (doc, blockquote, list items, callouts, table cells).
 *  - TOP_LEVEL_BLOCKS are allowed only at the top level of the document.
 * This is exactly the structure `validateDocument` enforces.
 */
export const BASE_BLOCKS = "paragraph | heading | bulletList | orderedList | blockquote | codeBlock | horizontalRule | image";
export const TOP_LEVEL_BLOCKS = "table | callout | embed | video | attachment | block | reusableBlock";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    nexusImage: {
      setImage: (attrs: { assetId: string; alt?: string | null; caption?: string | null }) => ReturnType;
    };
    callout: {
      setCallout: (attrs?: { tone?: CalloutTone }) => ReturnType;
      toggleCallout: (attrs?: { tone?: CalloutTone }) => ReturnType;
    };
    embed: {
      setEmbed: (attrs: { provider: EmbedProvider; videoId: string; title?: string }) => ReturnType;
    };
    video: {
      setVideo: (attrs: { assetId: string; title?: string | null }) => ReturnType;
    };
    attachment: {
      setAttachment: (attrs: { assetId: string; label?: string }) => ReturnType;
    };
    contentBlock: {
      insertBlock: (attrs: { blockType: string; data?: Record<string, unknown> }) => ReturnType;
    };
    reusableBlock: {
      insertReusableBlock: (attrs: { blockId: string }) => ReturnType;
    };
    blockActions: {
      moveBlockUp: () => ReturnType;
      moveBlockDown: () => ReturnType;
      duplicateBlock: () => ReturnType;
      deleteBlock: () => ReturnType;
    };
  }
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
/** Attributes are written by the node's own renderHTML, so attribute-level rendering is disabled. */
const noRender = () => ({});

/** The document node: base blocks and top-level-only blocks. */
export const NexusDocument = TiptapNode.create({
  name: "doc",
  topNode: true,
  content: `(${BASE_BLOCKS} | ${TOP_LEVEL_BLOCKS})+`,
});

/**
 * A block image that references a media asset by id. The stored document never contains a URL:
 * URLs are resolved at render time so the delivery host (local, CDN) can change without rewriting content.
 * `previewSrc` only affects what the editor shows while editing.
 */
export const MediaImage = TiptapNode.create<{ previewSrc: (assetId: string) => string }>({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { previewSrc: (assetId: string) => `/api/media/${assetId}/small` };
  },

  addAttributes() {
    return {
      assetId: { default: null, parseHTML: (el) => el.getAttribute("data-asset-id"), renderHTML: noRender },
      alt: { default: null, parseHTML: (el) => el.getAttribute("alt"), renderHTML: noRender },
      caption: { default: null, parseHTML: (el) => el.getAttribute("data-caption"), renderHTML: noRender },
    };
  },

  parseHTML() {
    return [{ tag: "img[data-asset-id]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const assetId = String(node.attrs.assetId ?? "");
    const caption = typeof node.attrs.caption === "string" && node.attrs.caption ? { "data-caption": node.attrs.caption } : {};
    return ["img", mergeAttributes(HTMLAttributes, { "data-asset-id": assetId, alt: node.attrs.alt ?? "", src: this.options.previewSrc(assetId), ...caption })];
  },

  addCommands() {
    return {
      setImage:
        (attrs) =>
        ({ commands }) =>
          isUuid(attrs.assetId)
            ? commands.insertContent({
                type: this.name,
                attrs: {
                  assetId: attrs.assetId.toLowerCase(),
                  alt: attrs.alt ? str(attrs.alt, LIMITS.maxAltLength) : null,
                  caption: attrs.caption ? str(attrs.caption, LIMITS.maxCaptionLength) : null,
                },
              })
            : false,
    };
  },
});

const toneOf = (v: unknown): CalloutTone => (isCalloutTone(v) ? v : "info");

export const Callout = TiptapNode.create({
  name: "callout",
  group: "topBlock",
  content: `(${BASE_BLOCKS})+`,
  defining: true,

  addAttributes() {
    return { tone: { default: "info", parseHTML: (el) => toneOf(el.getAttribute("data-tone")), renderHTML: noRender } };
  },

  parseHTML() {
    return [{ tag: "aside[data-callout]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const tone = toneOf(node.attrs.tone);
    return ["aside", mergeAttributes(HTMLAttributes, { "data-callout": "", "data-tone": tone, class: `nx-callout nx-callout-${tone}`, role: "note" }), 0];
  },

  addCommands() {
    return {
      setCallout:
        (attrs = {}) =>
        ({ commands }) =>
          commands.wrapIn(this.name, { tone: toneOf(attrs.tone) }),
      toggleCallout:
        (attrs = {}) =>
        ({ commands }) =>
          commands.toggleWrap(this.name, { tone: toneOf(attrs.tone) }),
    };
  },
});

export const Embed = TiptapNode.create({
  name: "embed",
  group: "topBlock",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      provider: { default: "youtube", parseHTML: (el) => el.getAttribute("data-provider"), renderHTML: noRender },
      videoId: { default: "", parseHTML: (el) => el.getAttribute("data-video-id"), renderHTML: noRender },
      title: { default: "", parseHTML: (el) => str(el.getAttribute("data-title"), LIMITS.maxTitleLength), renderHTML: noRender },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-embed]", getAttrs: (el) => (isValidEmbedId(el.getAttribute("data-provider"), el.getAttribute("data-video-id")) ? {} : false) }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { provider, videoId, title } = node.attrs as { provider: string; videoId: string; title: string };
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-embed": "",
        "data-provider": provider,
        "data-video-id": videoId,
        "data-title": title ?? "",
        class: "nx-embed-placeholder",
      }),
      `${provider === "vimeo" ? "Vimeo" : "YouTube"} video: ${title || videoId}`,
    ];
  },

  addCommands() {
    return {
      setEmbed:
        (attrs) =>
        ({ commands }) =>
          isValidEmbedId(attrs.provider, attrs.videoId)
            ? commands.insertContent({
                type: this.name,
                attrs: { provider: attrs.provider, videoId: attrs.videoId, title: str(attrs.title, LIMITS.maxTitleLength) },
              })
            : false,
    };
  },
});

export const Video = TiptapNode.create({
  name: "video",
  group: "topBlock",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      assetId: { default: null, parseHTML: (el) => el.getAttribute("data-asset-id"), renderHTML: noRender },
      title: { default: null, parseHTML: (el) => el.getAttribute("data-title") || null, renderHTML: noRender },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-video]", getAttrs: (el) => (isUuid(el.getAttribute("data-asset-id")) ? {} : false) }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const title = typeof node.attrs.title === "string" ? node.attrs.title : "";
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-video": "",
        "data-asset-id": String(node.attrs.assetId ?? ""),
        "data-title": title,
        class: "nx-video-placeholder",
      }),
      `Video${title ? `: ${title}` : ""}`,
    ];
  },

  addCommands() {
    return {
      setVideo:
        (attrs) =>
        ({ commands }) =>
          isUuid(attrs.assetId)
            ? commands.insertContent({
                type: this.name,
                attrs: { assetId: attrs.assetId.toLowerCase(), title: attrs.title ? str(attrs.title, LIMITS.maxTitleLength) : null },
              })
            : false,
    };
  },
});

export const Attachment = TiptapNode.create({
  name: "attachment",
  group: "topBlock",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      assetId: { default: null, parseHTML: (el) => el.getAttribute("data-asset-id"), renderHTML: noRender },
      label: { default: "", parseHTML: (el) => str(el.getAttribute("data-label"), LIMITS.maxLabelLength), renderHTML: noRender },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-attachment]", getAttrs: (el) => (isUuid(el.getAttribute("data-asset-id")) ? {} : false) }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = typeof node.attrs.label === "string" ? node.attrs.label : "";
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-attachment": "",
        "data-asset-id": String(node.attrs.assetId ?? ""),
        "data-label": label,
        class: "nx-attachment-placeholder",
      }),
      `File${label ? `: ${label}` : ""}`,
    ];
  },

  addCommands() {
    return {
      setAttachment:
        (attrs) =>
        ({ commands }) =>
          isUuid(attrs.assetId)
            ? commands.insertContent({ type: this.name, attrs: { assetId: attrs.assetId.toLowerCase(), label: str(attrs.label, LIMITS.maxLabelLength) } })
            : false,
    };
  },
});

function parseBlockData(raw: string | null): Record<string, unknown> | null {
  if (!raw || raw.length > LIMITS.maxBlockDataSize) return null;
  try {
    const r = sanitizeBlockData(JSON.parse(raw));
    return r.ok ? r.value : null;
  } catch {
    return null;
  }
}

/** A custom block (`type: "block"`): a registered block type plus plain JSON data, rendered by the host app. */
export const ContentBlock = TiptapNode.create({
  name: "block",
  group: "topBlock",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      blockType: { default: null, parseHTML: (el) => el.getAttribute("data-block-type"), renderHTML: noRender },
      data: { default: {}, parseHTML: (el) => parseBlockData(el.getAttribute("data-block-data")) ?? {}, renderHTML: noRender },
    };
  },

  parseHTML() {
    return [
      {
        tag: "div[data-block]",
        getAttrs: (el) => (isBlockType(el.getAttribute("data-block-type")) && parseBlockData(el.getAttribute("data-block-data") ?? "{}") ? {} : false),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const blockType = String(node.attrs.blockType ?? "");
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-block": "",
        "data-block-type": blockType,
        "data-block-data": JSON.stringify(node.attrs.data ?? {}),
        class: "nx-block-placeholder",
      }),
      `Block: ${blockType}`,
    ];
  },

  addCommands() {
    return {
      insertBlock:
        (attrs) =>
        ({ commands }) => {
          if (!isBlockType(attrs.blockType)) return false;
          const data = sanitizeBlockData(attrs.data ?? {});
          return data.ok ? commands.insertContent({ type: this.name, attrs: { blockType: attrs.blockType, data: data.value } }) : false;
        },
    };
  },
});

export const ReusableBlock = TiptapNode.create({
  name: "reusableBlock",
  group: "topBlock",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return { blockId: { default: null, parseHTML: (el) => el.getAttribute("data-block-id"), renderHTML: noRender } };
  },

  parseHTML() {
    return [{ tag: "div[data-reusable-block]", getAttrs: (el) => (isUuid(el.getAttribute("data-block-id")) ? {} : false) }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-reusable-block": "", "data-block-id": String(node.attrs.blockId ?? ""), class: "nx-reusable-block-placeholder" }),
      "Reusable block",
    ];
  },

  addCommands() {
    return {
      insertReusableBlock:
        (attrs) =>
        ({ commands }) =>
          isUuid(attrs.blockId) ? commands.insertContent({ type: this.name, attrs: { blockId: attrs.blockId.toLowerCase() } }) : false,
    };
  },
});

/** Tables are top-level only, and cells have no alignment attribute (the document format does not store it). */
export const NexusTable = Table.extend({ group: "topBlock" }).configure({ resizable: false });
const withoutAlign = (attrs: Attributes | object | undefined): Attributes => {
  const { align: _align, ...rest } = (attrs ?? {}) as Attributes;
  return rest;
};
export const NexusTableCell = TableCell.extend({
  content: `(${BASE_BLOCKS})+`,
  addAttributes() {
    return withoutAlign(this.parent?.());
  },
});
export const NexusTableHeader = TableHeader.extend({
  content: `(${BASE_BLOCKS})+`,
  addAttributes() {
    return withoutAlign(this.parent?.());
  },
});
export { TableRow };

// ---------------------------------------------------------------------------------------------------------
// Block actions on the top-level block containing the selection. Pure functions on a transaction, so they
// can be tested without a DOM; `dispatch: false` only reports whether the action is possible.
// ---------------------------------------------------------------------------------------------------------

function currentTopLevel(tr: Transaction) {
  if (tr.selection instanceof AllSelection) return null;
  const index = tr.selection.$from.index(0);
  if (index >= tr.doc.childCount) return null;
  let start = 0;
  for (let i = 0; i < index; i++) start += tr.doc.child(i).nodeSize;
  const node = tr.doc.child(index);
  return { index, start, end: start + node.nodeSize, node };
}

function restoreSelection(tr: Transaction, old: Selection, range: { start: number; end: number }, shift: number): void {
  const inside = old.from >= range.start && old.to <= range.end;
  try {
    if (inside && old instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, old.from + shift));
    else if (inside && old instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, old.anchor + shift, old.head + shift));
    else tr.setSelection(Selection.near(tr.doc.resolve(Math.min(range.start + shift, tr.doc.content.size))));
  } catch {
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(range.start + shift, tr.doc.content.size))));
  }
}

/** Moves the top-level block containing the selection one position up (-1) or down (1). */
export function moveTopLevelBlock(tr: Transaction, direction: -1 | 1, dispatch = true): boolean {
  const cur = currentTopLevel(tr);
  if (!cur) return false;
  const otherIndex = cur.index + direction;
  if (otherIndex < 0 || otherIndex >= tr.doc.childCount) return false;
  if (!dispatch) return true;
  const other = tr.doc.child(otherIndex);
  const sel = tr.selection;
  if (direction === -1) {
    tr.replaceWith(cur.start - other.nodeSize, cur.end, Fragment.from([cur.node, other]));
    restoreSelection(tr, sel, cur, -other.nodeSize);
  } else {
    tr.replaceWith(cur.start, cur.end + other.nodeSize, Fragment.from([other, cur.node]));
    restoreSelection(tr, sel, cur, other.nodeSize);
  }
  return true;
}

/** Inserts a copy of the top-level block containing the selection right after it and selects into the copy. */
export function duplicateTopLevelBlock(tr: Transaction, dispatch = true): boolean {
  const cur = currentTopLevel(tr);
  if (!cur) return false;
  if (!dispatch) return true;
  const sel = tr.selection;
  tr.insert(cur.end, cur.node.copy(cur.node.content));
  restoreSelection(tr, sel, cur, cur.node.nodeSize);
  return true;
}

/** Deletes the top-level block containing the selection (an empty paragraph replaces the last block). */
export function deleteTopLevelBlock(tr: Transaction, dispatch = true): boolean {
  const cur = currentTopLevel(tr);
  if (!cur) return false;
  if (!dispatch) return true;
  if (tr.doc.childCount === 1) {
    const para = tr.doc.type.schema.nodes.paragraph;
    if (!para) return false;
    tr.replaceWith(0, tr.doc.content.size, para.create());
  } else tr.delete(cur.start, cur.end);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(cur.start, tr.doc.content.size))));
  return true;
}

export const BlockActions = Extension.create({
  name: "blockActions",

  addCommands() {
    return {
      moveBlockUp:
        () =>
        ({ tr, dispatch }) =>
          moveTopLevelBlock(tr, -1, !!dispatch),
      moveBlockDown:
        () =>
        ({ tr, dispatch }) =>
          moveTopLevelBlock(tr, 1, !!dispatch),
      duplicateBlock:
        () =>
        ({ tr, dispatch }) =>
          duplicateTopLevelBlock(tr, !!dispatch),
      deleteBlock:
        () =>
        ({ tr, dispatch }) =>
          deleteTopLevelBlock(tr, !!dispatch),
    };
  },

  addKeyboardShortcuts() {
    return {
      "Alt-Shift-ArrowUp": () => this.editor.commands.moveBlockUp(),
      "Alt-Shift-ArrowDown": () => this.editor.commands.moveBlockDown(),
    };
  },
});

export interface ExtensionOptions {
  /** Editor-only preview URL for image assets. */
  previewSrc?: (assetId: string) => string;
  /** Placeholder text shown in empty paragraphs. */
  placeholder?: string;
  /** Character limit enforced by CharacterCount (default: the validator's total text limit). */
  characterLimit?: number;
  /**
   * Called for every extension in the set; return a replacement (for example `ext.extend({ addNodeView })`)
   * or the extension unchanged. Use this to attach React node views without changing the schema.
   */
  extend?: (name: string, extension: AnyExtension) => AnyExtension;
}

/**
 * The Tiptap extension set. Its node and mark types must stay inside the allow-list enforced by
 * `validateDocument`; a test builds the schema and checks both agree.
 */
/** StarterKit's extensions, flattened, with content expressions that do not depend on the "block" group. */
function starterKitExtensions(): AnyExtension[] {
  const kit = StarterKit.configure({
    document: false,
    codeBlock: false, // replaced by CodeBlockLowlight
    link: { openOnClick: false, autolink: true, protocols: ["http", "https", "mailto", "tel"], HTMLAttributes: { rel: "noopener noreferrer nofollow ugc" } },
  });
  // Direct children only: Tiptap flattens nested extensions (e.g. listItem's keymaps) itself.
  const addExtensions = getExtensionField<(() => AnyExtension[]) | undefined>(kit, "addExtensions", {
    name: kit.name,
    options: kit.options,
    storage: kit.storage,
  });
  return (addExtensions ? addExtensions() : []).map((ext) => {
    if (ext.name === "blockquote" && ext instanceof TiptapNode) return ext.extend({ content: `(${BASE_BLOCKS})+` });
    if (ext.name === "listItem" && ext instanceof TiptapNode) return ext.extend({ content: `paragraph (${BASE_BLOCKS})*` });
    return ext;
  });
}

export function createExtensions(options: ExtensionOptions = {}): AnyExtension[] {
  const list: AnyExtension[] = [
    ...starterKitExtensions(),
    NexusDocument,
    CodeBlockLowlight.configure({ lowlight }),
    options.previewSrc ? MediaImage.configure({ previewSrc: options.previewSrc }) : MediaImage,
    Callout,
    Embed,
    Video,
    Attachment,
    ContentBlock,
    ReusableBlock,
    NexusTable,
    TableRow,
    NexusTableHeader,
    NexusTableCell,
    Placeholder.configure({ placeholder: options.placeholder ?? "Write, or type / for commands" }),
    CharacterCount.configure({ limit: options.characterLimit ?? LIMITS.maxTotalText }),
    BlockActions,
  ];
  const extend = options.extend;
  return extend ? list.map((ext) => extend(ext.name, ext)) : list;
}
