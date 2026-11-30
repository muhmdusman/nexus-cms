import { z } from "zod";
import { EMBED_ID_PATTERNS, EMBED_PROVIDERS } from "./embed.ts";

// In the browser this module runs under a Content-Security-Policy without 'unsafe-eval'. Zod probes `new Function`
// when the first object schema is built, and the browser reports that probe as a CSP violation even though Zod
// catches the error. Jitless mode skips the probe; the server keeps the compiled fast path.
if (typeof window !== "undefined") z.config({ jitless: true });

/**
 * Versioned document format persisted for all content bodies:
 *   { version: 1, type: "doc", content: [ ...ProseMirror-style nodes ] }
 *
 * `validateDocument` is the trust boundary. It accepts only allow-listed node and mark types, drops every
 * attribute that is not allow-listed, restricts link protocols, and enforces size and depth limits.
 * What it returns is a normalized copy, and that copy is what gets stored and rendered.
 */

export const DOCUMENT_VERSION = 1;

export interface TextMark {
  type: "bold" | "italic" | "strike" | "underline" | "code" | "link";
  attrs?: { href: string };
}
export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: TextMark[];
}
export interface Document {
  version: typeof DOCUMENT_VERSION;
  type: "doc";
  content: DocNode[];
}

export const LIMITS = {
  maxDepth: 12,
  maxNodes: 10_000,
  maxTotalText: 500_000,
  maxAltLength: 300,
  maxHrefLength: 2048,
  maxCaptionLength: 300,
  maxTitleLength: 200,
  maxLabelLength: 200,
  /** Upper bound for table cell colspan/rowspan. */
  maxSpan: 20,
  /** Nesting depth of objects/arrays inside `block` data (the data object itself is depth 1). */
  maxBlockDataDepth: 6,
  /** JSON.stringify length of `block` data. */
  maxBlockDataSize: 20_000,
} as const;

export const CALLOUT_TONES = ["info", "success", "warning", "danger"] as const;
export type CalloutTone = (typeof CALLOUT_TONES)[number];
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BLOCK_TYPE_PATTERN = /^[a-z][a-z0-9_]{1,40}$/;
export const CODE_LANGUAGE_PATTERN = /^[a-z0-9+#.-]{1,30}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}
export function isCalloutTone(value: unknown): value is CalloutTone {
  return typeof value === "string" && (CALLOUT_TONES as readonly string[]).includes(value);
}
export function isBlockType(value: unknown): value is string {
  return typeof value === "string" && BLOCK_TYPE_PATTERN.test(value);
}

export type BlockDataResult = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Returns a deep copy of `value` if it is plain JSON data that is safe to store in a `block` node:
 * a plain object whose values are only objects, arrays, strings, finite numbers, booleans and null,
 * nested at most `LIMITS.maxBlockDataDepth` deep, at most `LIMITS.maxBlockDataSize` characters when
 * serialized, and without `__proto__`, `constructor` or `prototype` keys anywhere.
 */
export function sanitizeBlockData(value: unknown): BlockDataResult {
  if (!isPlainObject(value)) return { ok: false, error: "block data must be a plain object" };
  let error: string | null = null;
  let budget = LIMITS.maxBlockDataSize; // every JSON value costs at least one character
  const copy = (v: unknown, depth: number): unknown => {
    if (error !== null) return null;
    if (--budget < 0) {
      error = `block data exceeds ${LIMITS.maxBlockDataSize} characters`;
      return null;
    }
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) error = "block data numbers must be finite";
      return v;
    }
    if (Array.isArray(v) || isPlainObject(v)) {
      if (depth > LIMITS.maxBlockDataDepth) {
        error = `block data is nested deeper than ${LIMITS.maxBlockDataDepth}`;
        return null;
      }
      if (Array.isArray(v)) return Array.from(v, (x) => copy(x, depth + 1));
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v)) {
        if (FORBIDDEN_KEYS.has(k)) {
          error = `block data key "${k}" is not allowed`;
          return null;
        }
        out[k] = copy(v[k], depth + 1);
      }
      return out;
    }
    error = `block data cannot contain ${typeof v === "object" ? "non-plain objects" : typeof v}`;
    return null;
  };
  let out: unknown;
  try {
    out = copy(value, 1);
  } catch {
    return { ok: false, error: "block data could not be read" };
  }
  if (error !== null) return { ok: false, error };
  if (JSON.stringify(out).length > LIMITS.maxBlockDataSize) return { ok: false, error: `block data exceeds ${LIMITS.maxBlockDataSize} characters` };
  return { ok: true, value: out as Record<string, unknown> };
}

export function emptyDocument(): Document {
  return { version: DOCUMENT_VERSION, type: "doc", content: [{ type: "paragraph" }] };
}

/** Blocks allowed anywhere blocks are allowed (doc, blockquote, list items, callouts, table cells). */
const BLOCK_CONTENT = new Set(["paragraph", "heading", "bulletList", "orderedList", "blockquote", "codeBlock", "horizontalRule", "image"]);
/** Blocks allowed only at the top level of the document. */
const TOP_LEVEL_ONLY = ["table", "callout", "embed", "video", "attachment", "block", "reusableBlock"] as const;
const TOP_CONTENT = new Set([...BLOCK_CONTENT, ...TOP_LEVEL_ONLY]);
const LEAF_NODES = new Set(["horizontalRule", "image", "hardBreak", "embed", "video", "attachment", "block", "reusableBlock"]);
/** Nodes that must have at least one child to be valid (the editor schema requires it). */
const NEEDS_CONTENT: Record<string, string> = {
  bulletList: "a list needs at least one item",
  orderedList: "a list needs at least one item",
  table: "a table needs at least one row",
  tableRow: "a table row needs at least one cell",
  tableCell: "a table cell needs at least one block",
  tableHeader: "a table cell needs at least one block",
  callout: "a callout needs at least one block",
};
const INLINE_CONTENT = new Set(["text", "hardBreak"]);
const MARKS = new Set(["bold", "italic", "strike", "underline", "code", "link"]);
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

const uuid = z.string().regex(UUID_PATTERN, "must be a uuid");
const headingAttrs = z.object({ level: z.number().int().min(1).max(6) });
const codeAttrs = z.object({ language: z.string().regex(CODE_LANGUAGE_PATTERN).nullable().optional() });
const imageAttrs = z.object({
  assetId: uuid,
  alt: z.string().max(LIMITS.maxAltLength).nullable().optional(),
  caption: z.string().max(LIMITS.maxCaptionLength).nullable().optional(),
});
const span = z.number().int().min(1).max(LIMITS.maxSpan);
const cellAttrs = z.object({
  colspan: span.optional(),
  rowspan: span.optional(),
  colwidth: z.array(z.number().int().min(0).max(10_000)).max(LIMITS.maxSpan).nullable().optional(),
});
const calloutAttrs = z.object({ tone: z.enum(CALLOUT_TONES).optional() });
const embedAttrs = z.object({
  provider: z.enum(EMBED_PROVIDERS),
  videoId: z.string().max(20),
  title: z.string().max(LIMITS.maxTitleLength).nullable().optional(),
});
const videoAttrs = z.object({ assetId: uuid, title: z.string().max(LIMITS.maxTitleLength).nullable().optional() });
const attachmentAttrs = z.object({ assetId: uuid, label: z.string().max(LIMITS.maxLabelLength).nullable().optional() });
const blockAttrs = z.object({ blockType: z.string().regex(BLOCK_TYPE_PATTERN, "invalid block type"), data: z.unknown().optional() });
const reusableAttrs = z.object({ blockId: uuid });
const orderedAttrs = z.object({ start: z.number().int().min(0).max(100_000).optional() });

/** True if `href` is a relative path, a fragment, or uses an allow-listed protocol. */
export function isSafeHref(href: unknown): href is string {
  if (typeof href !== "string" || href.length === 0 || href.length > LIMITS.maxHrefLength) return false;
  if (/[\u0000-\u001f\u007f\s]/.test(href)) return false; // control chars and whitespace are used to disguise schemes
  if (href.startsWith("#") || (href.startsWith("/") && !href.startsWith("//"))) return true;
  try {
    return ALLOWED_PROTOCOLS.has(new URL(href).protocol);
  } catch {
    return false;
  }
}

export type ValidationResult = { ok: true; value: Document } | { ok: false; errors: string[] };

export interface ValidateOptions {
  /**
   * Validates the data of a `block` node against the block type's own schema. On success the stored data
   * is replaced by `value` (which is checked again as plain JSON); on failure the document is rejected.
   */
  validateBlock?: (blockType: string, data: unknown) => BlockDataResult;
}

export function validateDocument(input: unknown, options: ValidateOptions = {}): ValidationResult {
  const errors: string[] = [];
  const state = { nodes: 0, text: 0 };
  const fail = (path: string, msg: string): null => {
    if (errors.length < 20) errors.push(`${path}: ${msg}`);
    return null;
  };

  const root = input as { version?: unknown; type?: unknown; content?: unknown } | null;
  if (typeof root !== "object" || root === null || Array.isArray(root)) return { ok: false, errors: ["document must be an object"] };
  if (root.version !== DOCUMENT_VERSION) return { ok: false, errors: [`unsupported document version (expected ${DOCUMENT_VERSION})`] };
  if (root.type !== "doc") return { ok: false, errors: ['root type must be "doc"'] };
  if (!Array.isArray(root.content)) return { ok: false, errors: ["document content must be an array"] };

  const content: DocNode[] = [];
  root.content.forEach((child, i) => {
    const n = walk(child, `content[${i}]`, 1, "doc");
    if (n) content.push(n);
  });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { version: DOCUMENT_VERSION, type: "doc", content } };

  function walk(raw: unknown, path: string, depth: number, parent: string): DocNode | null {
    if (++state.nodes > LIMITS.maxNodes) return fail(path, `more than ${LIMITS.maxNodes} nodes`);
    if (depth > LIMITS.maxDepth) return fail(path, `nesting deeper than ${LIMITS.maxDepth}`);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail(path, "node must be an object");
    const node = raw as { type?: unknown; attrs?: unknown; content?: unknown; text?: unknown; marks?: unknown };
    const type = node.type;
    if (typeof type !== "string") return fail(path, "node type must be a string");

    if (type === "text") return walkText(node, path, parent);
    if (!isAllowedChild(parent, type)) return fail(path, `"${type}" is not allowed inside "${parent}"`);

    const out: DocNode = { type };
    const attrs = parseAttrs(type, node.attrs, path);
    if (attrs === null) return null;
    if (attrs) out.attrs = attrs;

    const children = node.content === undefined ? [] : node.content;
    if (!Array.isArray(children)) return fail(path, "content must be an array");
    if (LEAF_NODES.has(type) && children.length > 0) return fail(path, `"${type}" cannot have content`);
    const kids: DocNode[] = [];
    children.forEach((c, i) => {
      const k = walk(c, `${path}.content[${i}]`, depth + 1, type);
      if (k) kids.push(k);
    });
    if (kids.length > 0) out.content = kids;
    const needs = NEEDS_CONTENT[type];
    if (needs && kids.length === 0) return fail(path, needs);
    return out;
  }

  function walkText(node: { text?: unknown; marks?: unknown; content?: unknown }, path: string, parent: string): DocNode | null {
    if (parent !== "paragraph" && parent !== "heading" && parent !== "codeBlock") return fail(path, `text is not allowed inside "${parent}"`);
    if (typeof node.text !== "string" || node.text.length === 0) return fail(path, "text must be a non-empty string");
    if (node.content !== undefined) return fail(path, "text nodes cannot have content");
    state.text += node.text.length;
    if (state.text > LIMITS.maxTotalText) return fail(path, `document text exceeds ${LIMITS.maxTotalText} characters`);
    const out: DocNode = { type: "text", text: node.text };
    if (node.marks === undefined) return out;
    if (!Array.isArray(node.marks)) return fail(path, "marks must be an array");
    if (parent === "codeBlock" && node.marks.length > 0) return fail(path, "code blocks cannot contain marks");
    const marks: TextMark[] = [];
    for (const [i, m] of node.marks.entries()) {
      const mark = m as { type?: unknown; attrs?: { href?: unknown } };
      if (typeof mark !== "object" || mark === null || typeof mark.type !== "string" || !MARKS.has(mark.type))
        return fail(`${path}.marks[${i}]`, "unknown mark");
      if (mark.type === "link") {
        if (!isSafeHref(mark.attrs?.href)) return fail(`${path}.marks[${i}]`, "link URL is missing or uses a disallowed protocol");
        marks.push({ type: "link", attrs: { href: mark.attrs.href } });
      } else if (!marks.some((x) => x.type === mark.type)) {
        marks.push({ type: mark.type as TextMark["type"] });
      }
    }
    if (marks.length > 0) out.marks = marks;
    return out;
  }

  function parseAttrs(type: string, raw: unknown, path: string): Record<string, unknown> | undefined | null {
    const value = raw ?? {};
    const check = <T extends z.ZodTypeAny>(schema: T): z.infer<T> | null => {
      const r = schema.safeParse(value);
      if (!r.success) return fail(`${path}.attrs`, r.error.issues[0]?.message ?? "invalid attributes");
      return r.data;
    };
    switch (type) {
      case "heading": {
        const a = check(headingAttrs);
        return a ? { level: a.level } : null;
      }
      case "codeBlock": {
        const a = check(codeAttrs);
        return a ? (a.language ? { language: a.language } : undefined) : null;
      }
      case "image": {
        const a = check(imageAttrs);
        if (!a) return null;
        return a.caption
          ? { assetId: a.assetId.toLowerCase(), alt: a.alt ?? null, caption: a.caption }
          : { assetId: a.assetId.toLowerCase(), alt: a.alt ?? null };
      }
      case "tableCell":
      case "tableHeader": {
        const a = check(cellAttrs);
        return a ? { colspan: a.colspan ?? 1, rowspan: a.rowspan ?? 1, colwidth: a.colwidth ?? null } : null;
      }
      case "callout": {
        const a = check(calloutAttrs);
        return a ? { tone: a.tone ?? "info" } : null;
      }
      case "embed": {
        const a = check(embedAttrs);
        if (!a) return null;
        if (!EMBED_ID_PATTERNS[a.provider].test(a.videoId)) return fail(`${path}.attrs`, `invalid ${a.provider} video id`);
        return { provider: a.provider, videoId: a.videoId, title: a.title ?? "" };
      }
      case "video": {
        const a = check(videoAttrs);
        return a ? { assetId: a.assetId.toLowerCase(), title: a.title ?? null } : null;
      }
      case "attachment": {
        const a = check(attachmentAttrs);
        return a ? { assetId: a.assetId.toLowerCase(), label: a.label ?? "" } : null;
      }
      case "reusableBlock": {
        const a = check(reusableAttrs);
        return a ? { blockId: a.blockId.toLowerCase() } : null;
      }
      case "block": {
        const a = check(blockAttrs);
        if (!a) return null;
        const plain = sanitizeBlockData(a.data === undefined ? {} : a.data);
        if (!plain.ok) return fail(`${path}.attrs.data`, plain.error);
        if (!options.validateBlock) return { blockType: a.blockType, data: plain.value };
        let checked: BlockDataResult;
        try {
          checked = options.validateBlock(a.blockType, plain.value);
        } catch {
          return fail(`${path}.attrs.data`, `validation of block "${a.blockType}" failed`);
        }
        if (!checked.ok) return fail(`${path}.attrs.data`, `block "${a.blockType}": ${String(checked.error).slice(0, 300)}`);
        const again = sanitizeBlockData(checked.value);
        if (!again.ok) return fail(`${path}.attrs.data`, again.error);
        return { blockType: a.blockType, data: again.value };
      }
      case "orderedList": {
        const a = check(orderedAttrs);
        return a ? (a.start !== undefined && a.start !== 1 ? { start: a.start } : undefined) : null;
      }
      default:
        return undefined; // every other attribute is dropped
    }
  }
}

/** Structural rules. Text nodes are checked separately; code blocks accept text only; leaf nodes accept nothing. */
function isAllowedChild(parent: string, type: string): boolean {
  switch (parent) {
    case "doc":
      return TOP_CONTENT.has(type);
    case "blockquote":
    case "listItem":
    case "callout":
    case "tableCell":
    case "tableHeader":
      return BLOCK_CONTENT.has(type);
    case "bulletList":
    case "orderedList":
      return type === "listItem";
    case "table":
      return type === "tableRow";
    case "tableRow":
      return type === "tableCell" || type === "tableHeader";
    case "paragraph":
    case "heading":
      return INLINE_CONTENT.has(type);
    default:
      return false;
  }
}

/** All media asset ids referenced by image, video and attachment nodes, de-duplicated. Used to record media usage on save. */
export function extractAssetIds(doc: Document): string[] {
  const ids = new Set<string>();
  const visit = (n: DocNode): void => {
    if ((n.type === "image" || n.type === "video" || n.type === "attachment") && typeof n.attrs?.assetId === "string") ids.add(n.attrs.assetId);
    n.content?.forEach(visit);
  };
  doc.content.forEach(visit);
  return [...ids];
}

/** Ids of all reusable blocks referenced by the document, de-duplicated. */
export function extractReusableBlockIds(doc: Document): string[] {
  const ids = new Set<string>();
  const visit = (n: DocNode): void => {
    if (n.type === "reusableBlock" && typeof n.attrs?.blockId === "string") ids.add(n.attrs.blockId);
    n.content?.forEach(visit);
  };
  doc.content.forEach(visit);
  return [...ids];
}

/** Plain text of the document, block by block. Used for word counts, search and SEO analysis. */
export function plainText(doc: Document): string {
  const parts: string[] = [];
  const visit = (n: DocNode): void => {
    if (n.type === "text" && n.text) parts.push(n.text);
    else if (n.type === "hardBreak") parts.push(" ");
    n.content?.forEach(visit);
    if (["paragraph", "heading", "listItem", "blockquote", "codeBlock"].includes(n.type)) parts.push("\n");
  };
  doc.content.forEach(visit);
  return parts
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

export function wordCount(doc: Document): number {
  const text = plainText(doc);
  return text === "" ? 0 : text.split(/\s+/).length;
}
