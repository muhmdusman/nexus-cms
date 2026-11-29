import { createElement as h, Fragment, type ReactNode } from "react";
import type { DocNode, Document, TextMark } from "./document.ts";

export interface ResolvedImage {
  src: string;
  width?: number;
  height?: number;
  /** Alternative encodings, best first, e.g. AVIF then WebP. */
  sources?: Array<{ type: string; srcSet: string; sizes?: string }>;
}

export interface RenderOptions {
  /** Maps an asset id to delivery URLs. Return null to omit an image that is not available. */
  resolveImage: (assetId: string) => ResolvedImage | null;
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
    case "codeBlock": {
      const lang = typeof node.attrs?.language === "string" ? node.attrs.language : undefined;
      const text = (node.content ?? []).map((c) => c.text ?? "").join("");
      return h("pre", { key }, h("code", lang ? { className: `language-${lang}`, "data-language": lang } : null, text));
    }
    case "horizontalRule":
      return h("hr", { key });
    case "hardBreak":
      return h("br", { key });
    case "image":
      return renderImage(node, options, key);
    case "text":
      return renderText(node, key);
    default:
      return null; // unknown nodes are dropped, never rendered
  }
}

function renderImage(node: DocNode, options: RenderOptions, key: string): ReactNode {
  const assetId = node.attrs?.assetId;
  if (typeof assetId !== "string") return null;
  const img = options.resolveImage(assetId);
  if (!img) return null;
  const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
  const imgEl = h("img", {
    src: img.src,
    alt,
    loading: "lazy",
    decoding: "async",
    ...(img.width ? { width: img.width } : {}),
    ...(img.height ? { height: img.height } : {}),
  });
  const inner = img.sources?.length ? h("picture", null, ...img.sources.map((s) => h("source", { key: s.type, type: s.type, srcSet: s.srcSet, ...(s.sizes ? { sizes: s.sizes } : {}) })), imgEl) : imgEl;
  return h("figure", { key }, inner);
}

function renderText(node: DocNode, key: string): ReactNode {
  let out: ReactNode = node.text ?? "";
  // The first mark is the outermost element (ProseMirror order), so wrap from the last one inward.
  for (const mark of [...(node.marks ?? [])].reverse()) out = applyMark(mark, out);
  return h(Fragment, { key }, out);
}

function applyMark(mark: TextMark, child: ReactNode): ReactNode {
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
      const href = mark.attrs?.href ?? "";
      const external = /^https?:/i.test(href);
      return h("a", { href, ...(external ? { rel: "noopener noreferrer nofollow ugc" } : {}) }, child);
    }
    default:
      return child;
  }
}
