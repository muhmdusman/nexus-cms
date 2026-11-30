/** XML sitemaps (sitemaps.org 0.9), the Google image extension, and sitemap indexes. */
import { InvalidStructuredDataError, isSafeAbsoluteUrl, xmlEscape } from "./core.ts";

export const SITEMAP_MAX_URLS = 50_000;
/** Uncompressed size limit of one sitemap file. */
export const SITEMAP_MAX_BYTES = 50 * 1024 * 1024;
export const SITEMAP_MAX_IMAGES_PER_URL = 1000;

export const CHANGEFREQ_VALUES = ["always", "hourly", "daily", "weekly", "monthly", "yearly", "never"] as const;
export type ChangeFreq = (typeof CHANGEFREQ_VALUES)[number];

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
  /** Omitted when not one of CHANGEFREQ_VALUES. */
  changefreq?: ChangeFreq;
  /** 0.0 to 1.0, written with one decimal. Omitted when out of range. */
  priority?: number;
  /** Absolute image URLs (image sitemap extension). Others are dropped; at most 1000 are kept. */
  images?: string[];
}

const IMAGE_NS = "http://www.google.com/schemas/sitemap-image/1.1";
const lastmodTag = (v: string | undefined): string => (v && !Number.isNaN(Date.parse(v)) ? `<lastmod>${new Date(v).toISOString()}</lastmod>` : "");
const entryImages = (e: SitemapEntry): string[] => [...new Set((e.images ?? []).filter(isSafeAbsoluteUrl))].slice(0, SITEMAP_MAX_IMAGES_PER_URL);

function urlRow(e: SitemapEntry): string {
  let row = `  <url><loc>${xmlEscape(e.loc)}</loc>${lastmodTag(e.lastmod)}`;
  if (e.changefreq !== undefined && (CHANGEFREQ_VALUES as readonly string[]).includes(e.changefreq)) row += `<changefreq>${e.changefreq}</changefreq>`;
  if (typeof e.priority === "number" && Number.isFinite(e.priority) && e.priority >= 0 && e.priority <= 1)
    row += `<priority>${(Math.round(e.priority * 10) / 10).toFixed(1)}</priority>`;
  for (const img of entryImages(e)) row += `<image:image><image:loc>${xmlEscape(img)}</image:loc></image:image>`;
  return `${row}</url>`;
}

/**
 * XML sitemap with escaped URLs. Entries whose loc is not an absolute http(s) URL are dropped. The image namespace
 * is declared only when at least one entry has images. Use splitSitemap + buildSitemapIndexXml above 50,000 URLs.
 */
export function buildSitemapXml(entries: SitemapEntry[]): string {
  if (entries.length > SITEMAP_MAX_URLS) throw new InvalidStructuredDataError("a sitemap file can hold at most 50,000 URLs; split it with a sitemap index");
  const valid = entries.filter((e) => isSafeAbsoluteUrl(e.loc));
  const ns = valid.some((e) => entryImages(e).length > 0) ? ` xmlns:image="${IMAGE_NS}"` : "";
  const rows = valid.map(urlRow);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${ns}>\n${rows.join("\n")}\n</urlset>\n`;
}

/** Sitemap index pointing at several sitemap files. Non-absolute locs are dropped. */
export function buildSitemapIndexXml(sitemaps: Array<{ loc: string; lastmod?: string }>): string {
  if (sitemaps.length > SITEMAP_MAX_URLS) throw new InvalidStructuredDataError("a sitemap index can list at most 50,000 sitemaps");
  const rows = sitemaps.filter((s) => isSafeAbsoluteUrl(s.loc)).map((s) => `  <sitemap><loc>${xmlEscape(s.loc)}</loc>${lastmodTag(s.lastmod)}</sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</sitemapindex>\n`;
}

// Envelope bytes (XML declaration, urlset with both namespaces, newlines) with margin.
const ENVELOPE_BYTES = 512;

/**
 * Splits entries into chunks that each fit one sitemap file: at most `maxPerFile` URLs (1 to 50,000) and at most
 * 50 MB of XML. Order is preserved. Returns [] for no entries.
 */
export function splitSitemap<T extends SitemapEntry>(entries: readonly T[], maxPerFile = SITEMAP_MAX_URLS): T[][] {
  if (!Number.isInteger(maxPerFile) || maxPerFile < 1 || maxPerFile > SITEMAP_MAX_URLS) throw new RangeError("maxPerFile must be an integer from 1 to 50,000");
  const enc = new TextEncoder();
  const chunks: T[][] = [];
  let current: T[] = [];
  let bytes = ENVELOPE_BYTES;
  for (const e of entries) {
    const size = enc.encode(urlRow(e)).length + 1;
    if (current.length > 0 && (current.length >= maxPerFile || bytes + size > SITEMAP_MAX_BYTES)) {
      chunks.push(current);
      current = [];
      bytes = ENVELOPE_BYTES;
    }
    current.push(e);
    bytes += size;
  }
  if (current.length) chunks.push(current);
  return chunks;
}
