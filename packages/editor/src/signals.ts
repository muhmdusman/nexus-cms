import { plainText, type DocNode, type Document } from "./document.ts";

export interface SeoSignals {
  /** Plain text, block by block (same as `plainText`). */
  text: string;
  wordCount: number;
  headings: { level: number; text: string }[];
  images: { assetId: string; alt: string | null }[];
  /** Links in document order. Adjacent text nodes sharing one link are merged into a single entry. */
  links: { href: string; text: string }[];
  embeds: number;
  videos: number;
}

/** Pure extraction of the content signals used by the SEO analyzer. Safe to run on client and server. */
export function extractSeoSignals(doc: Document): SeoSignals {
  const text = plainText(doc);
  const signals: SeoSignals = { text, wordCount: text === "" ? 0 : text.split(/\s+/).length, headings: [], images: [], links: [], embeds: 0, videos: 0 };

  const inlineText = (n: DocNode): string =>
    (n.content ?? [])
      .map((c) => (c.type === "text" ? (c.text ?? "") : c.type === "hardBreak" ? " " : inlineText(c)))
      .join("")
      .replace(/\s+/g, " ")
      .trim();

  const collectLinks = (n: DocNode): void => {
    let current: { href: string; text: string } | null = null;
    for (const c of n.content ?? []) {
      const href = c.type === "text" ? c.marks?.find((m) => m.type === "link")?.attrs?.href : undefined;
      if (href === undefined) {
        current = null;
        continue;
      }
      if (current && current.href === href) current.text += c.text ?? "";
      else {
        current = { href, text: c.text ?? "" };
        signals.links.push(current);
      }
    }
  };

  const visit = (n: DocNode): void => {
    switch (n.type) {
      case "heading": {
        const level = Number(n.attrs?.level);
        signals.headings.push({ level: level >= 1 && level <= 6 ? level : 2, text: inlineText(n) });
        break;
      }
      case "image":
        if (typeof n.attrs?.assetId === "string") {
          const alt = typeof n.attrs.alt === "string" && n.attrs.alt.trim() !== "" ? n.attrs.alt : null;
          signals.images.push({ assetId: n.attrs.assetId, alt });
        }
        break;
      case "embed":
        signals.embeds++;
        break;
      case "video":
        signals.videos++;
        break;
    }
    if (n.type === "paragraph" || n.type === "heading") collectLinks(n);
    n.content?.forEach(visit);
  };
  doc.content.forEach(visit);
  for (const l of signals.links) l.text = l.text.replace(/\s+/g, " ").trim();
  return signals;
}
