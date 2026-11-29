/** robots.txt generation and sanitizing of user-provided robots rules. */
import { isSafeAbsoluteUrl } from "./core.ts";

export const ROBOTS_EXTRA_MAX_CHARS = 5000;

export interface RobotsOptions {
  sitemapUrl?: string;
  sitemapUrls?: string[];
  disallow?: string[];
  allow?: string[];
  /** User-provided rules from site settings. Sanitized with sanitizeRobotsExtra; ignored when noindexSite is true. */
  extra?: string;
  /**
   * Blocks crawling of the whole site ("Disallow: /"); allow, disallow and extra are ignored. Note that robots.txt
   * controls crawling: URLs that are linked from elsewhere can still be listed without content. Use a noindex
   * robots meta tag for pages that must not be indexed.
   */
  noindexSite?: boolean;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;

/** A rule path: starts with "/" or "*", no whitespace or control characters. */
const isRulePath = (p: string): boolean => /^[/*][^\s]*$/.test(p) && !new RegExp(CONTROL.source).test(p);

export function buildRobotsTxt(options: RobotsOptions): string {
  const lines = ["User-agent: *"];
  if (options.noindexSite) {
    lines.push("Disallow: /");
  } else {
    const disallow = (options.disallow ?? []).filter(isRulePath);
    const allow = (options.allow ?? []).filter(isRulePath);
    lines.push(...disallow.map((p) => `Disallow: ${p}`), ...allow.map((p) => `Allow: ${p}`));
    if (!disallow.length && !allow.length) lines.push("Allow: /");
    const extra = options.extra ? sanitizeRobotsExtra(options.extra).text : "";
    if (extra) lines.push("", extra);
  }
  const sitemaps = [...new Set([...(options.sitemapUrl ? [options.sitemapUrl] : []), ...(options.sitemapUrls ?? [])].filter(isSafeAbsoluteUrl))];
  if (sitemaps.length) lines.push("", ...sitemaps.map((u) => `Sitemap: ${u}`));
  return `${lines.join("\n")}\n`;
}

const DIRECTIVE = /^(user-agent|allow|disallow|crawl-delay|sitemap)[ \t]*:[ \t]*(.*)$/i;
const CANONICAL: Record<string, string> = { "user-agent": "User-agent", allow: "Allow", disallow: "Disallow", "crawl-delay": "Crawl-delay", sitemap: "Sitemap" };

function sanitizeLine(raw: string): string | null {
  const line = raw.replace(CONTROL, "").trim();
  if (line === "") return "";
  if (line.startsWith("#")) return line;
  const m = DIRECTIVE.exec(line);
  if (!m) return null;
  const name = CANONICAL[m[1]!.toLowerCase()]!;
  // A "#" starts a comment, except inside a Sitemap URL where it could be part of the URL (kept whole there).
  let value = m[2]!.trim();
  let comment = "";
  if (name !== "Sitemap") {
    const hash = value.indexOf("#");
    if (hash !== -1) {
      comment = value.slice(hash).trim();
      value = value.slice(0, hash).trim();
    }
  }
  let ok: boolean;
  switch (name) {
    case "User-agent":
      ok = /^[A-Za-z0-9_*.\-/ ]+$/.test(value) && value.length <= 200;
      break;
    case "Allow":
    case "Disallow":
      ok = value === "" || isRulePath(value); // An empty Disallow means "allow everything", which is valid.
      break;
    case "Crawl-delay":
      ok = /^\d{1,5}(?:\.\d{1,3})?$/.test(value);
      break;
    default:
      ok = isSafeAbsoluteUrl(value);
  }
  if (!ok) return null;
  return `${name}:${value ? ` ${value}` : ""}${comment ? ` ${comment}` : ""}`;
}

/**
 * Keeps only lines that follow the robots.txt grammar: User-agent, Allow, Disallow, Crawl-delay, Sitemap (absolute
 * URL) and "#" comments. Control and invisible formatting characters are removed, directive names are written in
 * canonical case, runs of blank lines collapse to one, and output stops before it would exceed 5,000 characters.
 * `dropped` counts non-blank input lines that were not kept.
 */
export function sanitizeRobotsExtra(text: string): { text: string; dropped: number } {
  const out: string[] = [];
  let dropped = 0;
  let length = 0;
  for (const raw of String(text ?? "").split(/\r\n|\r|\n|\u2028|\u2029/)) {
    const line = sanitizeLine(raw);
    if (line === null) {
      dropped++;
      continue;
    }
    if (line === "") {
      if (out.length && out[out.length - 1] !== "") {
        out.push("");
        length += 1;
      }
      continue;
    }
    const cost = line.length + (out.length ? 1 : 0);
    if (length + cost > ROBOTS_EXTRA_MAX_CHARS) {
      dropped++;
      continue;
    }
    out.push(line);
    length += cost;
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return { text: out.join("\n"), dropped };
}
