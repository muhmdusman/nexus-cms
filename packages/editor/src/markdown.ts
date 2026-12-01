import { Marked, type Token, type Tokens } from "marked";
import {
  isBlockType,
  isCalloutTone,
  isSafeHref,
  isUuid,
  validateDocument,
  CODE_LANGUAGE_PATTERN,
  DOCUMENT_VERSION,
  type CalloutTone,
  type DocNode,
  type Document,
  type TextMark,
} from "./document.ts";
import { embedCanonicalUrl, parseEmbedUrl } from "./embed.ts";

/**
 * Markdown import and export. Server-safe: no DOM, and raw HTML in the input is never passed through.
 *
 * Import walks `marked` lexer tokens (GFM) and builds document nodes directly; the result is run through
 * `validateDocument`, so anything the converter produces is held to the same allow-list as editor content.
 */

/** Upper bound on Markdown input accepted by `markdownToDocument`. */
export const MAX_MARKDOWN_LENGTH = 1_000_000;

const ALERT_TONES: Record<string, CalloutTone> = { NOTE: "info", TIP: "info", IMPORTANT: "info", WARNING: "warning", CAUTION: "danger" };
const TONE_ALERTS: Record<CalloutTone, string> = { info: "NOTE", success: "TIP", warning: "WARNING", danger: "CAUTION" };
/** Mark order of the editor schema (link, bold, italic, strike). `code` excludes every other mark there. */
const MARK_RANK: Record<string, number> = { link: 0, bold: 1, italic: 2, strike: 3, underline: 4, code: 5 };
const CELL_ATTRS = { colspan: 1, rowspan: 1, colwidth: null };

// ---------------------------------------------------------------------------------------------------------
// Markdown → Document
// ---------------------------------------------------------------------------------------------------------

/** Converts Markdown to a validated document. Throws if the input is too large or the result is invalid. */
export function markdownToDocument(md: string): Document {
  if (typeof md !== "string") throw new TypeError("markdownToDocument expects a string");
  if (md.length > MAX_MARKDOWN_LENGTH) throw new Error(`Markdown input exceeds ${MAX_MARKDOWN_LENGTH} characters`);
  // A private instance, so extensions registered on the global `marked` elsewhere cannot change parsing.
  const tokens = new Marked({ gfm: true, breaks: false }).lexer(md.replace(/\r\n?/g, "\n"));
  const content = convertBlocks(tokens, true);
  const r = validateDocument({ version: DOCUMENT_VERSION, type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] });
  if (!r.ok) throw new Error(`Markdown could not be converted to a valid document: ${r.errors.join("; ")}`);
  return r.value;
}

function paragraph(content: DocNode[]): DocNode {
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
}

function convertBlocks(tokens: readonly Token[], top: boolean): DocNode[] {
  const out: DocNode[] = [];
  for (const t of tokens) out.push(...convertBlock(t, top));
  return out;
}

function convertBlock(t: Token, top: boolean): DocNode[] {
  switch (t.type) {
    case "space":
    case "def":
      return [];
    case "heading": {
      const tok = t as Tokens.Heading;
      const content = convertInline(tok.tokens);
      return [
        content.length > 0
          ? { type: "heading", attrs: { level: Math.min(Math.max(tok.depth, 1), 6) }, content }
          : { type: "heading", attrs: { level: Math.min(Math.max(tok.depth, 1), 6) } },
      ];
    }
    case "paragraph": {
      const tok = t as Tokens.Paragraph;
      if (top) {
        const embed = bareEmbed(tok.tokens);
        if (embed) return [embed];
      }
      const content = convertInline(tok.tokens);
      return content.length > 0 ? [paragraph(content)] : [];
    }
    case "text": {
      // Block-level text appears in tight list items.
      const tok = t as Tokens.Text;
      const content = tok.tokens ? convertInline(tok.tokens) : textNodes(decodeEntities(tok.text), []);
      return content.length > 0 ? [paragraph(content)] : [];
    }
    case "list": {
      const tok = t as Tokens.List;
      const items: DocNode[] = tok.items.map((item) => {
        const blocks = convertBlocks(item.tokens, false);
        // The editor's listItem must start with a paragraph.
        if (blocks[0]?.type !== "paragraph") blocks.unshift({ type: "paragraph" });
        return { type: "listItem", content: blocks };
      });
      if (items.length === 0) return [];
      if (!tok.ordered) return [{ type: "bulletList", content: items }];
      const start = typeof tok.start === "number" && Number.isInteger(tok.start) ? Math.min(Math.max(tok.start, 0), 100_000) : 1;
      return [start !== 1 ? { type: "orderedList", attrs: { start }, content: items } : { type: "orderedList", content: items }];
    }
    case "blockquote": {
      const tok = t as Tokens.Blockquote;
      if (top) {
        const callout = alertCallout(tok);
        if (callout) return [callout];
      }
      const content = convertBlocks(tok.tokens, false);
      return [{ type: "blockquote", content: content.length > 0 ? content : [paragraph([])] }];
    }
    case "code": {
      const tok = t as Tokens.Code;
      const lang = (tok.lang ?? "").trim().split(/\s+/)[0] ?? "";
      const node: DocNode = { type: "codeBlock" };
      if (CODE_LANGUAGE_PATTERN.test(lang)) node.attrs = { language: lang };
      if (tok.text.length > 0) node.content = [{ type: "text", text: tok.text }];
      return [node];
    }
    case "hr":
      return [{ type: "horizontalRule" }];
    case "table": {
      const tok = t as Tokens.Table;
      const cell = (c: Tokens.TableCell, type: "tableHeader" | "tableCell"): DocNode => ({
        type,
        attrs: { ...CELL_ATTRS },
        content: [paragraph(convertInline(c.tokens))],
      });
      if (!top) {
        // Tables are top-level only; inside quotes and lists they become one paragraph per row.
        return [tok.header, ...tok.rows]
          .map((row) =>
            joinInline(
              row.map((c) => convertInline(c.tokens)),
              " | ",
            ),
          )
          .filter((c) => c.length > 0)
          .map(paragraph);
      }
      const rows: DocNode[] = [];
      if (tok.header.length > 0) rows.push({ type: "tableRow", content: tok.header.map((c) => cell(c, "tableHeader")) });
      for (const r of tok.rows) if (r.length > 0) rows.push({ type: "tableRow", content: r.map((c) => cell(c, "tableCell")) });
      return rows.length > 0 ? [{ type: "table", content: rows }] : [];
    }
    case "html": {
      const text = htmlToPlainText((t as Tokens.HTML).text);
      return text ? [paragraph([{ type: "text", text }])] : [];
    }
    default: {
      const tok = t as { tokens?: Token[]; text?: unknown };
      if (Array.isArray(tok.tokens)) {
        const content = convertInline(tok.tokens);
        return content.length > 0 ? [paragraph(content)] : [];
      }
      if (typeof tok.text === "string" && tok.text.trim()) return [paragraph(textNodes(decodeEntities(tok.text), []))];
      return [];
    }
  }
}

/** A paragraph consisting only of a bare YouTube/Vimeo URL becomes an embed. */
function bareEmbed(tokens: readonly Token[]): DocNode | null {
  const meaningful = tokens.filter((x) => !(x.type === "text" && !(x as Tokens.Text).text.trim()));
  if (meaningful.length !== 1) return null;
  const only = meaningful[0]!;
  let url: string | null = null;
  if (only.type === "link") {
    const link = only as Tokens.Link;
    if (link.text.trim() === link.href || link.text.trim() === link.href.replace(/^https?:\/\//, "")) url = link.href;
  } else if (only.type === "text") url = (only as Tokens.Text).text.trim();
  const parsed = url ? parseEmbedUrl(url) : null;
  return parsed ? { type: "embed", attrs: { provider: parsed.provider, videoId: parsed.videoId, title: "" } } : null;
}

/** GitHub alert syntax: a blockquote whose first line is `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]`. */
function alertCallout(tok: Tokens.Blockquote): DocNode | null {
  const first = tok.tokens[0];
  if (first?.type !== "paragraph") return null;
  const para = first as Tokens.Paragraph;
  const m = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i.exec(para.text);
  const lead = para.tokens[0];
  if (!m || lead?.type !== "text") return null;
  const leadText = lead as Tokens.Text;
  const marker = /^\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i.exec(leadText.text);
  if (!marker) return null;
  const rest = leadText.text.slice(marker[0].length);
  const restTokens: Token[] = [...(rest ? [{ type: "text", raw: rest, text: rest } satisfies Tokens.Text] : []), ...para.tokens.slice(1)];
  const firstContent = convertInline(restTokens);
  const content = [...(firstContent.length > 0 ? [paragraph(firstContent)] : []), ...convertBlocks(tok.tokens.slice(1), false)];
  return { type: "callout", attrs: { tone: ALERT_TONES[m[1]!.toUpperCase()] ?? "info" }, content: content.length > 0 ? content : [paragraph([])] };
}

function joinInline(parts: DocNode[][], sep: string): DocNode[] {
  const out: DocNode[] = [];
  parts
    .filter((p) => p.length > 0)
    .forEach((p, i) => {
      if (i > 0) pushText(out, sep, []);
      for (const n of p)
        if (n.type === "text") pushText(out, n.text ?? "", n.marks ?? []);
        else out.push(n);
    });
  return out;
}

function convertInline(tokens: readonly Token[]): DocNode[] {
  const out: DocNode[] = [];
  let rawDepth = 0; // inside an inline <script>/<style> element: drop its text
  const walk = (list: readonly Token[], marks: TextMark[]): void => {
    for (const t of list) {
      switch (t.type) {
        case "html": {
          const html = (t as Tokens.Tag).text;
          if (/^<(script|style|textarea|title|iframe|noscript)\b/i.test(html)) rawDepth++;
          else if (/^<\/(script|style|textarea|title|iframe|noscript)\s*>/i.test(html)) rawDepth = Math.max(0, rawDepth - 1);
          break; // inline HTML tags are dropped; text between them stays as plain text
        }
        case "text": {
          if (rawDepth > 0) break;
          const tok = t as Tokens.Text;
          if (tok.tokens && tok.tokens.length > 0) walk(tok.tokens, marks);
          else pushText(out, decodeEntities(tok.text), marks);
          break;
        }
        case "escape":
          if (rawDepth === 0) pushText(out, (t as Tokens.Escape).text, marks);
          break;
        case "strong":
          walk((t as Tokens.Strong).tokens, [...marks, { type: "bold" }]);
          break;
        case "em":
          walk((t as Tokens.Em).tokens, [...marks, { type: "italic" }]);
          break;
        case "del":
          walk((t as Tokens.Del).tokens, [...marks, { type: "strike" }]);
          break;
        case "codespan":
          if (rawDepth === 0) pushText(out, (t as Tokens.Codespan).text, [...marks, { type: "code" }]);
          break;
        case "br":
          out.push({ type: "hardBreak" });
          break;
        case "link": {
          const tok = t as Tokens.Link;
          walk(tok.tokens, isSafeHref(tok.href) ? [...marks.filter((m) => m.type !== "link"), { type: "link", attrs: { href: tok.href } }] : marks);
          break;
        }
        case "image": {
          // Markdown images cannot reference media assets: keep them as a link to the URL, or drop them.
          const tok = t as Tokens.Image;
          if (!isSafeHref(tok.href)) break;
          const alt = plainInline(tok.tokens ?? []).trim() || tok.href;
          pushText(out, alt, [...marks.filter((m) => m.type !== "link"), { type: "link", attrs: { href: tok.href } }]);
          break;
        }
        default: {
          const tok = t as { tokens?: Token[]; text?: unknown };
          if (Array.isArray(tok.tokens)) walk(tok.tokens, marks);
          else if (typeof tok.text === "string" && rawDepth === 0) pushText(out, decodeEntities(tok.text), marks);
        }
      }
    }
  };
  walk(tokens, []);
  // Trim whitespace at the edges of the block, as Markdown rendering does.
  const firstText = out[0];
  if (firstText?.type === "text") firstText.text = (firstText.text ?? "").replace(/^\s+/, "");
  const lastText = out[out.length - 1];
  if (lastText?.type === "text") lastText.text = (lastText.text ?? "").replace(/\s+$/, "");
  return out.filter((n) => n.type !== "text" || (n.text ?? "") !== "");
}

function plainInline(tokens: readonly Token[]): string {
  return tokens
    .map((t) => {
      const tok = t as { type: string; tokens?: Token[]; text?: unknown };
      if (tok.type === "html") return "";
      if (Array.isArray(tok.tokens)) return plainInline(tok.tokens);
      return typeof tok.text === "string" ? (tok.type === "text" ? decodeEntities(tok.text) : tok.text) : "";
    })
    .join("");
}

/** Normalizes marks to the editor schema: canonical order, no duplicates, and `code` never combined with other marks. */
function canonicalMarks(marks: readonly TextMark[]): TextMark[] {
  const byType = new Map<string, TextMark>();
  for (const m of marks) byType.set(m.type, m); // innermost link wins
  if (byType.has("code")) {
    // In the editor `code` excludes all other marks; keep a link if there is one, otherwise only the code.
    if (byType.has("link")) byType.delete("code");
    else return [{ type: "code" }];
  }
  return [...byType.values()].sort((a, b) => (MARK_RANK[a.type] ?? 9) - (MARK_RANK[b.type] ?? 9));
}

const sameMarks = (a: readonly TextMark[] = [], b: readonly TextMark[] = []): boolean =>
  a.length === b.length && a.every((m, i) => m.type === b[i]!.type && m.attrs?.href === b[i]!.attrs?.href);

function textNodes(text: string, marks: TextMark[]): DocNode[] {
  const out: DocNode[] = [];
  pushText(out, text, marks);
  return out;
}

function pushText(out: DocNode[], raw: string, marks: readonly TextMark[]): void {
  const text = raw.replace(/\s*\n\s*/g, " ").replace(/\u0000/g, "\ufffd");
  if (text === "") return;
  const ms = canonicalMarks(marks);
  const prev = out[out.length - 1];
  if (prev?.type === "text" && sameMarks(prev.marks, ms)) {
    prev.text = (prev.text ?? "") + text;
    return;
  }
  out.push(ms.length > 0 ? { type: "text", text, marks: ms } : { type: "text", text });
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "\u00a9",
  reg: "\u00ae",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (m, e: string) => {
    if (e.startsWith("#")) {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "\ufffd";
      return String.fromCodePoint(cp);
    }
    return NAMED_ENTITIES[e] ?? m;
  });
}

/** Raw HTML is never kept: comments, scripts and styles are removed, tags stripped, the remaining text kept. */
function htmlToPlainText(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<(script|style|textarea|title|iframe|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<[^>]*>?/g, " ");
  return decodeEntities(stripped).replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------------------------------------
// Document → Markdown
// ---------------------------------------------------------------------------------------------------------

/**
 * Converts a document to GFM. Lossy where Markdown has no equivalent: underline is dropped, table cells
 * are flattened to inline text and the first row becomes the header row, callout tone "success" is
 * exported as `[!TIP]`, embed titles and image captions are dropped. Media and custom blocks become inert
 * HTML comments such as `<!-- nexus:video assetId=... -->`; images become `![alt](nexus-asset:ID)`.
 */
export function documentToMarkdown(doc: Document): string {
  const out = blocksToMd(doc.content);
  return out === "" ? "" : `${out}\n`;
}

const LIST_TYPES = new Set(["bulletList", "orderedList"]);

function blocksToMd(nodes: readonly DocNode[]): string {
  const parts: string[] = [];
  let prevType: string | null = null;
  for (const n of nodes) {
    const md = blockToMd(n);
    if (md === null) continue;
    // Two adjacent lists of the same kind would merge into one list; an empty comment keeps them apart.
    if (prevType !== null && prevType === n.type && LIST_TYPES.has(n.type)) parts.push("<!-- -->");
    parts.push(md);
    prevType = n.type;
  }
  return parts.join("\n\n");
}

function prefixLines(s: string, first: string, rest: string): string {
  return s
    .split("\n")
    .map((line, i) => (i === 0 ? first + line : line === "" ? rest.trimEnd() : rest + line))
    .join("\n");
}

function blockToMd(n: DocNode): string | null {
  switch (n.type) {
    case "paragraph": {
      const md = inlineToMd(n.content ?? [], false);
      return md === "" ? null : md;
    }
    case "heading": {
      const level = Number(n.attrs?.level);
      const md = inlineToMd(n.content ?? [], false);
      return md === "" ? null : `${"#".repeat(level >= 1 && level <= 6 ? level : 2)} ${md}`;
    }
    case "bulletList":
    case "orderedList": {
      const start = typeof n.attrs?.start === "number" ? n.attrs.start : 1;
      return (n.content ?? [])
        .map((item, i) => {
          const marker = n.type === "orderedList" ? `${start + i}. ` : "- ";
          const children = item.content ?? [];
          let body = "";
          children.forEach((c, j) => {
            const md = blockToMd(c);
            if (md === null) return;
            body += j === 0 || body === "" ? md : `${LIST_TYPES.has(c.type) ? "\n" : "\n\n"}${md}`;
          });
          return prefixLines(body, marker, " ".repeat(marker.length));
        })
        .join("\n");
    }
    case "blockquote": {
      const body = blocksToMd(n.content ?? []);
      return prefixLines(body, "> ", "> ");
    }
    case "callout": {
      const tone = isCalloutTone(n.attrs?.tone) ? n.attrs.tone : "info";
      const body = blocksToMd(n.content ?? []);
      return prefixLines(`[!${TONE_ALERTS[tone]}]${body ? `\n${body}` : ""}`, "> ", "> ");
    }
    case "codeBlock": {
      const text = (n.content ?? []).map((c) => c.text ?? "").join("");
      const lang = typeof n.attrs?.language === "string" && CODE_LANGUAGE_PATTERN.test(n.attrs.language) ? n.attrs.language : "";
      const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
      const fence = "`".repeat(Math.max(3, longest + 1));
      return `${fence}${lang}\n${text}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "image": {
      const id = n.attrs?.assetId;
      if (!isUuid(id)) return null;
      const alt = typeof n.attrs?.alt === "string" ? escapeText(n.attrs.alt.replace(/\s+/g, " "), false) : "";
      return `![${alt}](nexus-asset:${id})`;
    }
    case "table":
      return tableToMd(n);
    case "embed":
      return embedCanonicalUrl(n.attrs?.provider, n.attrs?.videoId);
    case "video":
      return isUuid(n.attrs?.assetId) ? `<!-- nexus:video assetId=${n.attrs.assetId} -->` : null;
    case "attachment":
      return isUuid(n.attrs?.assetId) ? `<!-- nexus:attachment assetId=${n.attrs.assetId} -->` : null;
    case "block":
      return isBlockType(n.attrs?.blockType) ? `<!-- nexus:block blockType=${n.attrs.blockType} -->` : null;
    case "reusableBlock":
      return isUuid(n.attrs?.blockId) ? `<!-- nexus:reusableBlock blockId=${n.attrs.blockId} -->` : null;
    default:
      return null;
  }
}

function tableToMd(n: DocNode): string | null {
  const rows = (n.content ?? []).map((row) =>
    (row.content ?? []).map((cell) =>
      (cell.content ?? [])
        .map((b) => (b.type === "paragraph" || b.type === "heading" ? inlineToMd(b.content ?? [], true) : ""))
        .filter((s) => s !== "")
        .join(" "),
    ),
  );
  if (rows.length === 0) return null;
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const line = (cells: string[]) => `| ${Array.from({ length: cols }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(rows[0]!), line(Array.from({ length: cols }, () => "---")), ...rows.slice(1).map(line)].join("\n");
}

function markOpen(m: TextMark): string {
  return m.type === "link" ? "[" : m.type === "bold" ? "**" : m.type === "italic" ? "*" : m.type === "strike" ? "~~" : "";
}
function markClose(m: TextMark): string {
  if (m.type === "link") return `](${escapeHref(m.attrs?.href ?? "")})`;
  return markOpen(m);
}
function escapeHref(href: string): string {
  return href.replace(/[()\\<>]/g, "\\$&");
}

/** Escapes text so Markdown parses it back as the same literal characters. */
function escapeText(s: string, lineStart: boolean): string {
  let out = s
    .replace(/[\\`*_[\]<>~|]/g, "\\$&")
    .replace(/&(?=#?[A-Za-z0-9]+;)/g, "\\&")
    .replace(/\b(https?|ftp):\/\//gi, "$1\\://")
    .replace(/\bwww\./gi, "www\\.")
    .replace(/([A-Za-z0-9._%+-])@(?=[A-Za-z0-9-])/g, "$1\\@");
  if (lineStart) out = out.replace(/^([#>+=-]|\d+[.)])/, (m) => (/^\d/.test(m) ? `${m.slice(0, -1)}\\${m.slice(-1)}` : `\\${m}`));
  return out;
}

function codeSpan(text: string, table: boolean): string {
  const t = table ? text.replace(/\|/g, "\\|") : text;
  const longest = Math.max(0, ...(t.match(/`+/g) ?? []).map((r) => r.length));
  const ticks = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(t) || /^ .*[^ ].* $/.test(t) ? " " : "";
  return `${ticks}${pad}${t}${pad}${ticks}`;
}

const markEq = (a: TextMark, b: TextMark) => a.type === b.type && a.attrs?.href === b.attrs?.href;

function inlineToMd(nodes: readonly DocNode[], table: boolean): string {
  let out = "";
  let pending = "";
  const stack: TextMark[] = [];
  const closeTo = (k: number) => {
    while (stack.length > k) out += markClose(stack.pop()!);
  };
  for (const n of nodes) {
    if (n.type === "hardBreak") {
      closeTo(0);
      pending = "";
      out += table ? " " : "\\\n";
      continue;
    }
    if (n.type !== "text" || !n.text) continue;
    const text = n.text.replace(/\n/g, " ");
    const marks = canonicalMarks(n.marks ?? []).filter((m) => m.type !== "underline");
    const isCode = marks.some((m) => m.type === "code");
    const wrap = marks.filter((m) => m.type !== "code");
    const [, lead = "", core = "", trail = ""] = isCode ? ["", "", text, ""] : (/^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? []);
    if (core === "") {
      pending += text;
      continue;
    }
    let k = 0;
    while (k < stack.length && k < wrap.length && markEq(stack[k]!, wrap[k]!)) k++;
    closeTo(k);
    out += pending + lead;
    pending = "";
    const opened = wrap.slice(k);
    for (const m of opened) {
      out += markOpen(m);
      stack.push(m);
    }
    const lineStart = opened.length === 0 && (out.trim() === "" || out.endsWith("\n"));
    out += isCode ? codeSpan(core, table) : escapeText(core, lineStart);
    pending = trail;
  }
  closeTo(0);
  return out
    .replace(/^[ \t]+/, "")
    .replace(/[ \t]+$/, "")
    .replace(/\n[ \t]+/g, "\n");
}
