/**
 * Pure helpers for the public website (/s/{org}/{site}/...): site-relative links, redirect targets, title templates,
 * pagination parameters, the application-wide robots.txt and the RSS feed. No server or framework imports, so the
 * functions run under `node --test` (see public-site.test.ts).
 */
import { sanitizeRobotsExtra } from "@nexus-cms/seo";

/** Base path of a public site, e.g. "/s/acme/blog". */
export function siteBasePath(orgSlug: string, siteSlug: string): string {
  return `/s/${encodeURIComponent(orgSlug)}/${encodeURIComponent(siteSlug)}`;
}

/** Absolute origin of the application without a trailing slash. */
export function appOrigin(appUrl: string): string {
  return appUrl.replace(/\/+$/, "");
}

const ABSOLUTE = /^(https?:|mailto:)/i;

/**
 * Href for a link stored in site settings or entry data. Paths starting with "/" are site-relative and get the site
 * base path ("/" is the site home); absolute http(s) and mailto: links pass through. Anything else (protocol-relative
 * "//host", "javascript:", relative paths) returns null so it is never rendered.
 */
export function siteHref(basePath: string, href: string): string | null {
  const h = href.trim();
  if (h.startsWith("/") && !h.startsWith("//") && !h.startsWith("/\\")) return h === "/" ? basePath : `${basePath}${h}`;
  if (ABSOLUTE.test(h) && !/\s/.test(h)) return h;
  return null;
}

export interface RedirectTarget {
  location: string;
  permanent: boolean;
}

/**
 * Where a site redirect points. Relative destinations ("/new-path") are site-relative; absolute http(s) URLs are used
 * as they are. 301 and 308 are permanent, 302 and 307 temporary. Returns null for a destination that is neither (the
 * database constraint already forbids those) so the caller can answer 404 instead of redirecting somewhere unsafe.
 */
export function redirectTarget(basePath: string, destination: string, status: number): RedirectTarget | null {
  const d = destination.trim();
  let location: string;
  if (d.startsWith("/") && !d.startsWith("//") && !d.startsWith("/\\") && !/\s/.test(d)) location = d === "/" ? basePath : `${basePath}${d}`;
  else if (/^https?:\/\/[^\s/]+/i.test(d) && !/\s/.test(d)) location = d;
  else return null;
  return { location, permanent: status === 301 || status === 308 };
}

/** Applies a site title template ("%s | Site"). An empty template or one without %s leaves the title unchanged. */
export function applyTitleTemplate(template: string | null | undefined, title: string): string {
  const t = (template ?? "").trim();
  if (!t.includes("%s")) return title;
  return t.split("%s").join(title);
}

/**
 * Parses the `?page=` query parameter. Missing means page 1. Returns null for anything that is not a whole number from
 * 1 to 10,000 (callers answer 404, which keeps crawlers out of endless pagination).
 */
export function parsePageParam(value: string | string[] | undefined): number | null {
  if (value === undefined) return 1;
  const v = Array.isArray(value) ? value[0] : value;
  if (v === undefined || !/^[1-9]\d{0,4}$/.test(v)) return null;
  const n = Number(v);
  return n <= 10_000 ? n : null;
}

/** Number of pages for a total (at least 1). */
export function pageCount(total: number, perPage: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, perPage)));
}

/** URL of a list page: page 1 has no query parameter so it has one canonical address. */
export function withPage(path: string, page: number): string {
  return page <= 1 ? path : `${path}?page=${page}`;
}

// ------------------------------------------------------------------------------------------------- robots.txt

export interface SiteRobots {
  orgSlug: string;
  siteSlug: string;
  noindex: boolean;
  robotsExtra: string;
}

/** Application paths that are never crawled. */
export const APP_DISALLOW = ["/dashboard", "/api", "/preview", "/auth"] as const;

/**
 * Allow/Disallow rules of a site's extra robots text, prefixed with the site base path.
 *
 * The application serves one robots.txt for every site, with a single "User-agent: *" group. Per-site user-agent
 * groups are therefore not supported: only rules that apply to every crawler (before any User-agent line, or inside
 * a "User-agent: *" group) are kept. Rules of groups for specific crawlers are dropped rather than widened to all
 * crawlers. Other directives (Crawl-delay, Sitemap) are ignored; empty "Disallow:" lines mean "allow everything",
 * which is already the default, and are dropped too.
 */
export function siteRobotsRules(basePath: string, robotsExtra: string): string[] {
  const out: string[] = [];
  let groupAgents: string[] | null = null; // null: before any User-agent line
  let lastWasAgent = false;
  for (const line of sanitizeRobotsExtra(robotsExtra).text.split("\n")) {
    if (line === "" || line.startsWith("#")) continue;
    const m = /^(User-agent|Allow|Disallow|Crawl-delay|Sitemap):\s*(.*)$/.exec(line);
    if (!m) continue;
    const name = m[1]!;
    const value = m[2]!.replace(/\s#.*$/, "").trim();
    if (name === "User-agent") {
      groupAgents = lastWasAgent && groupAgents ? [...groupAgents, value] : [value];
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (name !== "Allow" && name !== "Disallow") continue;
    if (groupAgents && !groupAgents.includes("*")) continue;
    if (value === "") continue;
    const path = value.startsWith("/") ? value : `/${value}`; // "*.pdf" becomes "/*.pdf" under the site
    out.push(`${name}: ${basePath}${path}`);
  }
  return [...new Set(out)];
}

/** The application-wide robots.txt: app paths, per-site rules and one Sitemap line per indexable site. */
export function buildAppRobotsTxt(appUrl: string, sites: readonly SiteRobots[]): string {
  const origin = appOrigin(appUrl);
  const rules: string[] = APP_DISALLOW.map((p) => `Disallow: ${p}`);
  const sitemaps: string[] = [];
  for (const s of sites) {
    const base = siteBasePath(s.orgSlug, s.siteSlug);
    if (s.noindex) {
      // The trailing slash keeps "/s/acme/blog-2" crawlable; "$" also blocks the home page without the slash.
      rules.push(`Disallow: ${base}/`, `Disallow: ${base}$`);
      continue;
    }
    rules.push(...siteRobotsRules(base, s.robotsExtra));
    sitemaps.push(`Sitemap: ${origin}${base}/sitemap.xml`);
  }
  const lines = ["User-agent: *", ...rules];
  if (sitemaps.length) lines.push("", ...sitemaps);
  return `${lines.join("\n")}\n`;
}

// ------------------------------------------------------------------------------------------------- RSS 2.0

const XML_INVALID = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

/** Escapes text for XML element content and attribute values; removes characters XML 1.0 does not allow. */
export function xmlText(value: string): string {
  return value.replace(XML_INVALID, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export interface RssItem {
  title: string;
  url: string;
  description?: string | null;
  publishedAt: string;
}

export interface RssChannel {
  title: string;
  siteUrl: string;
  feedUrl: string;
  description: string;
  language?: string;
  items: readonly RssItem[];
}

const rssDate = (iso: string): string | null => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).toUTCString();
};

/** RSS 2.0 document with an atom:link self reference. Every value is escaped. */
export function buildRssXml(ch: RssChannel): string {
  const items = ch.items.map((i) => {
    const date = rssDate(i.publishedAt);
    return [
      "    <item>",
      `      <title>${xmlText(i.title)}</title>`,
      `      <link>${xmlText(i.url)}</link>`,
      `      <guid isPermaLink="true">${xmlText(i.url)}</guid>`,
      ...(date ? [`      <pubDate>${date}</pubDate>`] : []),
      ...(i.description?.trim() ? [`      <description>${xmlText(i.description.trim())}</description>`] : []),
      "    </item>",
    ].join("\n");
  });
  const latest = ch.items
    .map((i) => Date.parse(i.publishedAt))
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => b - a)[0];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${xmlText(ch.title)}</title>`,
    `    <link>${xmlText(ch.siteUrl)}</link>`,
    `    <description>${xmlText(ch.description || ch.title)}</description>`,
    `    <atom:link href="${xmlText(ch.feedUrl)}" rel="self" type="application/rss+xml"/>`,
    ...(ch.language && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(ch.language) ? [`    <language>${ch.language}</language>`] : []),
    ...(latest !== undefined ? [`    <lastBuildDate>${new Date(latest).toUTCString()}</lastBuildDate>`] : []),
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

// ------------------------------------------------------------------------------------------------- field values

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuidString = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** Field keys the publishing snapshot adds itself; they are rendered by dedicated UI, not as custom fields. */
export const RESERVED_FIELD_KEYS = new Set(["featuredMediaId", "summary", "relations", "description"]);

/** "publishedOn" / "published_on" -> "Published on". */
export function humanizeKey(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
}

export type FieldValue =
  | { kind: "text"; value: string }
  | { kind: "url"; value: string }
  | { kind: "date"; value: string }
  | { kind: "ref"; id: string }
  | { kind: "list"; items: FieldValue[] };

/**
 * Classifies a stored custom field value for safe display. Strings, numbers and booleans become text (React escapes
 * it; nothing is ever rendered as HTML); http(s) URLs become links; ISO dates become dates; uuids are references to
 * media or entries that the caller resolves (and skips when unresolved). Objects and nested arrays are skipped.
 */
export function classifyFieldValue(v: unknown, depth = 0): FieldValue | null {
  if (typeof v === "string") {
    const s = v.trim();
    if (!s) return null;
    if (UUID.test(s)) return { kind: "ref", id: s.toLowerCase() };
    if (/^https?:\/\/[^\s]+$/i.test(s)) return { kind: "url", value: s };
    if (/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(s) && !Number.isNaN(Date.parse(s))) return { kind: "date", value: s };
    return { kind: "text", value: s.length > 2000 ? `${s.slice(0, 1999)}\u2026` : s };
  }
  if (typeof v === "number") return Number.isFinite(v) ? { kind: "text", value: String(v) } : null;
  if (typeof v === "boolean") return { kind: "text", value: v ? "Yes" : "No" };
  if (Array.isArray(v) && depth === 0) {
    const items = v
      .slice(0, 50)
      .map((x) => classifyFieldValue(x, 1))
      .filter((x): x is FieldValue => x !== null);
    return items.length ? { kind: "list", items } : null;
  }
  return null;
}
