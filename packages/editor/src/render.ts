import { createElement as h, Fragment, type ReactNode } from "react";
import { isBlockType, isCalloutTone, isSafeHref, type DocNode, type Document, type TextMark } from "./document.ts";
import { embedPlayerSrc } from "./embed.ts";
import { isHighlightLanguage, lowlight } from "./highlight.ts";

export interface ResolvedImage {
  src: string;
  width?: number;
  height?: number;
  /** Alternative encodings, best first, e.g. AVIF then WebP. */
  sources?: Array<{ type: string; srcSet: string; sizes?: string }>;
}

export interface ResolvedVideo {
  src: string;
  type?: string;
  poster?: string;
  width?: number;
  height?: number;
}

export interface ResolvedFile {
  href: string;
  name: string;
  sizeBytes?: number;
  mimeType?: string;
}

export interface ResolvedReusableBlock {
  blockType: string;
  data: Record<string, unknown>;
}

export interface RenderOptions {
  /** Maps an asset id to delivery URLs. Return null to omit an image that is not available. */
  resolveImage: (assetId: string) => ResolvedImage | null;
  /** Maps a video asset id to its delivery URL. Video nodes are omitted when absent or when it returns null. */
  resolveVideo?: (assetId: string) => ResolvedVideo | null;
  /** Maps a file asset id to a download URL. Attachment nodes are omitted when absent or when it returns null. */
  resolveFile?: (assetId: string) => ResolvedFile | null;
  /** Renders a custom `block` (and resolved reusable blocks). Block nodes are omitted when absent. */
  renderBlock?: (blockType: string, data: Record<string, unknown>, key: string) => ReactNode;
  /** Loads a reusable block by id. Reusable blocks are omitted when absent, unresolved, or without `renderBlock`. */
  resolveReusableBlock?: (blockId: string) => ResolvedReusableBlock | null;
  /**
   * Maps a safe link href before rendering, e.g. to prefix site-relative links ("/about") with the site's base path.
   * The result is checked again and the original href is kept when it is not safe.
   */
  resolveHref?: (href: string) => string;
}

/**
 * Renders a validated document to React elements. Everything is built through React, which escapes text
 * and attribute values, and only allow-listed elements and attributes are produced. There is no
 * dangerouslySetInnerHTML and no stored HTML.
 *
 * Callers must pass documents through `validateDocument` first (the server does this on save and publish).
 */
export function renderDocument(doc: Document, options: RenderOptions): ReactNode {
  return h(Fragment, null, ...doc.content.map((n, i) => renderNode(n, options, String(i))));
}

function renderChildren(node: DocNode, options: RenderOptions, key: string): ReactNode[] {
  return (node.content ?? []).map((c, i) => renderNode(c, options, `${key}.${i}`));
}

function renderNode(node: DocNode, options: RenderOptions, key: string): ReactNode {
  switch (node.type) {
    case "paragraph":
      return h("p", { key }, ...renderChildren(node, options, key));
    case "heading": {
      const level = Number(node.attrs?.level);
      const tag = level >= 1 && level <= 6 ? (`h${level}` as const) : "h2";
      return h(tag, { key }, ...renderChildren(node, options, key));
    }
    case "bulletList":
      return h("ul", { key }, ...renderChildren(node, options, key));
    case "orderedList": {
      const start = typeof node.attrs?.start === "number" ? node.attrs.start : undefined;
      return h("ol", { key, ...(start !== undefined ? { start } : {}) }, ...renderChildren(node, options, key));
    }
    case "listItem":
      return h("li", { key }, ...renderChildren(node, options, key));
    case "blockquote":
      return h("blockquote", { key }, ...renderChildren(node, options, key));
    case "codeBlock":
      return renderCodeBlock(node, key);
    case "horizontalRule":
      return h("hr", { key });
    case "hardBreak":
      return h("br", { key });
    case "image":
      return renderImage(node, options, key);
    case "text":
      return renderText(node, key, options);
    case "table":
      return h("div", { key, className: "nx-table-wrap" }, h("table", null, h("tbody", null, ...renderChildren(node, options, key))));
    case "tableRow":
      return h("tr", { key }, ...renderChildren(node, options, key));
    case "tableHeader":
    case "tableCell":
      return renderCell(node, options, key);
    case "callout": {
      const tone = isCalloutTone(node.attrs?.tone) ? node.attrs.tone : "info";
      return h("aside", { key, className: `nx-callout nx-callout-${tone}`, role: "note" }, ...renderChildren(node, options, key));
    }
    case "embed":
      return renderEmbed(node, key);
    case "video":
      return renderVideo(node, options, key);
    case "attachment":
      return renderAttachment(node, options, key);
    case "block": {
      const blockType = node.attrs?.blockType;
      const data = node.attrs?.data;
      if (!options.renderBlock || !isBlockType(blockType) || !isRecord(data)) return null;
      return h(Fragment, { key }, options.renderBlock(blockType, data, key));
    }
    case "reusableBlock": {
      const blockId = node.attrs?.blockId;
      if (!options.renderBlock || !options.resolveReusableBlock || typeof blockId !== "string") return null;
      const resolved = options.resolveReusableBlock(blockId);
      if (!resolved || !isBlockType(resolved.blockType) || !isRecord(resolved.data)) return null;
      return h(Fragment, { key }, options.renderBlock(resolved.blockType, resolved.data, key));
    }
    default:
      return null; // unknown nodes are dropped, never rendered
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** http(s) or same-origin path. Resolver output is trusted code, but a bad URL must still never reach an attribute. */
function isSafeMediaUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length === 0 || url.length > 4096 || /[\u0000-\u001f\u007f\s]/.test(url)) return false;
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const p = new URL(url).protocol;
    return p === "https:" || p === "http:";
  } catch {
    return false;
  }
}

const positiveInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

function renderCell(node: DocNode, options: RenderOptions, key: string): ReactNode {
  const colspan = node.attrs?.colspan;
  const rowspan = node.attrs?.rowspan;
  const props = {
    key,
    ...(node.type === "tableHeader" ? { scope: "col" } : {}),
    ...(positiveInt(colspan) && colspan > 1 ? { colSpan: Math.min(colspan, 20) } : {}),
    ...(positiveInt(rowspan) && rowspan > 1 ? { rowSpan: Math.min(rowspan, 20) } : {}),
  };
  return h(node.type === "tableHeader" ? "th" : "td", props, ...renderChildren(node, options, key));
}

function renderCodeBlock(node: DocNode, key: string): ReactNode {
  const lang = typeof node.attrs?.language === "string" && /^[a-z0-9+#.-]{1,30}$/i.test(node.attrs.language) ? node.attrs.language : undefined;
  const text = (node.content ?? []).map((c) => c.text ?? "").join("");
  if (lang && isHighlightLanguage(lang)) {
    let highlighted: ReactNode[] | null = null;
    try {
      highlighted = hastToReact(lowlight.highlight(lang, text).children, key);
    } catch {
      highlighted = null;
    }
    if (highlighted) return h("pre", { key }, h("code", { className: `hljs language-${lang}`, "data-language": lang }, ...highlighted));
  }
  return h("pre", { key }, h("code", lang ? { className: `language-${lang}`, "data-language": lang } : null, text));
}

/**
 * Converts lowlight's hast output to React. Only `text` nodes and `span` elements with highlight.js class
 * names are kept; every other node type, tag or property is dropped.
 */
function hastToReact(nodes: readonly unknown[], key: string): ReactNode[] {
  const out: ReactNode[] = [];
  nodes.forEach((raw, i) => {
    const n = raw as { type?: unknown; value?: unknown; tagName?: unknown; properties?: { className?: unknown }; children?: unknown };
    if (n.type === "text" && typeof n.value === "string") out.push(n.value);
    else if (n.type === "element" && n.tagName === "span") {
      const cls = Array.isArray(n.properties?.className)
        ? n.properties.className.filter((c): c is string => typeof c === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(c)).join(" ")
        : "";
      const children = Array.isArray(n.children) ? hastToReact(n.children, `${key}.${i}`) : [];
      out.push(h("span", { key: `${key}.${i}`, ...(cls ? { className: cls } : {}) }, ...children));
    }
  });
  return out;
}

function renderImage(node: DocNode, options: RenderOptions, key: string): ReactNode {
  const assetId = node.attrs?.assetId;
  if (typeof assetId !== "string") return null;
  const img = options.resolveImage(assetId);
  if (!img) return null;
  const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
  const caption = typeof node.attrs?.caption === "string" && node.attrs.caption !== "" ? node.attrs.caption : null;
  const imgEl = h("img", {
    src: img.src,
    alt,
    loading: "lazy",
    decoding: "async",
    ...(img.width ? { width: img.width } : {}),
    ...(img.height ? { height: img.height } : {}),
  });
  const inner = img.sources?.length
    ? h("picture", null, ...img.sources.map((s) => h("source", { key: s.type, type: s.type, srcSet: s.srcSet, ...(s.sizes ? { sizes: s.sizes } : {}) })), imgEl)
    : imgEl;
  return h("figure", { key }, inner, caption !== null ? h("figcaption", null, caption) : null);
}

function renderEmbed(node: DocNode, key: string): ReactNode {
  const provider = node.attrs?.provider;
  const src = embedPlayerSrc(provider, node.attrs?.videoId);
  if (!src) return null;
  const rawTitle = typeof node.attrs?.title === "string" ? node.attrs.title.slice(0, 200) : "";
  const title = rawTitle || (provider === "youtube" ? "YouTube video" : "Vimeo video");
  return h(
    "div",
    { key, className: `nx-embed nx-embed-${provider as string}` },
    h(
      "div",
      { className: "nx-embed-ratio" },
      h("iframe", {
        src,
        title,
        width: 560,
        height: 315,
        loading: "lazy",
        allow: "accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen",
        referrerPolicy: "strict-origin-when-cross-origin",
        sandbox: "allow-scripts allow-same-origin allow-presentation allow-popups",
      }),
    ),
  );
}

function renderVideo(node: DocNode, options: RenderOptions, key: string): ReactNode {
  const assetId = node.attrs?.assetId;
  if (typeof assetId !== "string" || !options.resolveVideo) return null;
  const v = options.resolveVideo(assetId);
  if (!v || !isSafeMediaUrl(v.src)) return null;
  const title = typeof node.attrs?.title === "string" && node.attrs.title !== "" ? node.attrs.title : null;
  const video = h(
    "video",
    {
      controls: true,
      preload: "metadata",
      playsInline: true,
      src: v.src,
      ...(isSafeMediaUrl(v.poster) ? { poster: v.poster } : {}),
      ...(positiveInt(v.width) ? { width: v.width } : {}),
      ...(positiveInt(v.height) ? { height: v.height } : {}),
      ...(title ? { "aria-label": title } : {}),
    },
    h("track", { kind: "captions" }),
  );
  return h("figure", { key, className: "nx-video" }, video, title ? h("figcaption", null, title) : null);
}

/** Human-readable size with binary multiples, e.g. 1536 → "1.5 KB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  return u === 0 ? `${Math.round(n)} B` : `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[u]}`;
}

function renderAttachment(node: DocNode, options: RenderOptions, key: string): ReactNode {
  const assetId = node.attrs?.assetId;
  if (typeof assetId !== "string" || !options.resolveFile) return null;
  const f = options.resolveFile(assetId);
  if (!f || !isSafeMediaUrl(f.href)) return null;
  const label = typeof node.attrs?.label === "string" && node.attrs.label !== "" ? node.attrs.label : f.name;
  const size = typeof f.sizeBytes === "number" ? formatBytes(f.sizeBytes) : "";
  const sameOrigin = f.href.startsWith("/");
  return h(
    "p",
    { key, className: "nx-attachment" },
    h(
      "a",
      { href: f.href, rel: "noopener", ...(sameOrigin ? { download: f.name } : {}) },
      label,
      size ? h("span", { className: "nx-attachment-size" }, ` (${size})`) : null,
    ),
  );
}

function renderText(node: DocNode, key: string, options?: RenderOptions): ReactNode {
  let out: ReactNode = node.text ?? "";
  // The first mark is the outermost element (ProseMirror order), so wrap from the last one inward.
  for (const mark of [...(node.marks ?? [])].reverse()) out = applyMark(mark, out, options);
  return h(Fragment, { key }, out);
}

function applyMark(mark: TextMark, child: ReactNode, options?: RenderOptions): ReactNode {
  switch (mark.type) {
    case "bold":
      return h("strong", null, child);
    case "italic":
      return h("em", null, child);
    case "strike":
      return h("s", null, child);
    case "underline":
      return h("u", null, child);
    case "code":
      return h("code", null, child);
    case "link": {
      const raw = mark.attrs?.href;
      if (!isSafeHref(raw)) return child; // defence in depth for documents that bypassed validation
      const mapped = options?.resolveHref ? options.resolveHref(raw) : raw;
      const href = isSafeHref(mapped) ? mapped : raw;
      const external = /^https?:/i.test(href);
      return h("a", { href, ...(external ? { rel: "noopener noreferrer nofollow ugc" } : {}) }, child);
    }
    default:
      return child;
  }
}
