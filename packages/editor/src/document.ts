import { z } from "zod";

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

export const LIMITS = { maxDepth: 12, maxNodes: 10_000, maxTotalText: 500_000, maxAltLength: 300, maxHrefLength: 2048 } as const;

export function emptyDocument(): Document {
  return { version: DOCUMENT_VERSION, type: "doc", content: [{ type: "paragraph" }] };
}

const BLOCK_CONTENT = new Set(["paragraph", "heading", "bulletList", "orderedList", "blockquote", "codeBlock", "horizontalRule", "image"]);
const INLINE_CONTENT = new Set(["text", "hardBreak"]);
const MARKS = new Set(["bold", "italic", "strike", "underline", "code", "link"]);
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const headingAttrs = z.object({ level: z.number().int().min(1).max(6) });
const codeAttrs = z.object({ language: z.string().regex(/^[a-z0-9+#.-]{1,30}$/i).nullable().optional() });
const imageAttrs = z.object({ assetId: uuid, alt: z.string().max(LIMITS.maxAltLength).nullable().optional() });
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

export function validateDocument(input: unknown): ValidationResult {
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
    if ((type === "horizontalRule" || type === "image" || type === "hardBreak") && children.length > 0) return fail(path, `"${type}" cannot have content`);
    const kids: DocNode[] = [];
    children.forEach((c, i) => {
      const k = walk(c, `${path}.content[${i}]`, depth + 1, type);
      if (k) kids.push(k);
    });
    if (kids.length > 0) out.content = kids;
    if ((type === "bulletList" || type === "orderedList") && kids.length === 0) return fail(path, "a list needs at least one item");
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
      if (typeof mark !== "object" || mark === null || typeof mark.type !== "string" || !MARKS.has(mark.type)) return fail(`${path}.marks[${i}]`, "unknown mark");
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
        return a ? { assetId: a.assetId.toLowerCase(), alt: a.alt ?? null } : null;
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
    case "blockquote":
    case "listItem":
      return BLOCK_CONTENT.has(type);
    case "bulletList":
    case "orderedList":
      return type === "listItem";
    case "paragraph":
    case "heading":
      return INLINE_CONTENT.has(type);
    default:
      return false;
  }
}

/** All media asset ids referenced by image nodes, de-duplicated. Used to record media usage on save. */
export function extractAssetIds(doc: Document): string[] {
  const ids = new Set<string>();
  const visit = (n: DocNode): void => {
    if (n.type === "image" && typeof n.attrs?.assetId === "string") ids.add(n.attrs.assetId);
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
  return parts.join("").replace(/[ \t]+\n/g, "\n").trim();
}

export function wordCount(doc: Document): number {
  const text = plainText(doc);
  return text === "" ? 0 : text.split(/\s+/).length;
}
