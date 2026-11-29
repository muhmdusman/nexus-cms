/** Redirect validation, chain resolution, path normalization and slug suggestions. */
import { isSafeAbsoluteUrl } from "./core.ts";
import { asciiWords, STOP_WORDS } from "./text.ts";

export const MAX_PATH_LENGTH = 2048;
export const REDIRECT_TYPES = [301, 302, 307, 308] as const;
export type RedirectType = (typeof REDIRECT_TYPES)[number];

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
// RFC 3986 pchar plus "/" and "%" (percent escapes are checked separately).
const PATH_SAFE = /[A-Za-z0-9\-._~!$&'()*+,;=:@/%]/;

/**
 * Canonical form of a site-relative path for redirect matching, or null when the input is not a safe site path.
 * - adds a leading "/", collapses "//", removes "." segments and the trailing slash (except for "/")
 * - drops the query string and fragment
 * - percent-encodes characters outside RFC 3986 (spaces, non-ASCII) and lowercases percent-escape hex digits
 * - rejects "..", control characters, backslashes, protocol-relative ("//host") or scheme ("http:") inputs,
 *   malformed percent escapes, and paths longer than 2048 characters
 */
export function normalizePath(input: string): string | null {
  if (typeof input !== "string" || input.length > MAX_PATH_LENGTH || CONTROL.test(input) || input.includes("\\")) return null;
  const trimmed = input.replace(/^ +| +$/g, "");
  if (trimmed.startsWith("//")) return null;
  const cut = trimmed.search(/[?#]/);
  let path = cut === -1 ? trimmed : trimmed.slice(0, cut);
  if (path === "") return null;
  if (!path.startsWith("/")) {
    // "http:..." or "javascript:..." would be a scheme, not a relative path.
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path)) return null;
    path = `/${path}`;
  }
  let encoded = "";
  for (const ch of path) {
    if (PATH_SAFE.test(ch)) encoded += ch;
    else for (const b of new TextEncoder().encode(ch)) encoded += `%${b.toString(16).padStart(2, "0")}`;
  }
  if (/%(?![0-9a-fA-F]{2})/.test(encoded)) return null;
  encoded = encoded.replace(/%[0-9a-fA-F]{2}/g, (m) => m.toLowerCase());
  const segments: string[] = [];
  for (const seg of encoded.split("/")) {
    if (seg === "" || seg === "." || seg === "%2e") continue;
    if (seg === ".." || /^(?:\.|%2e){2}$/.test(seg)) return null;
    segments.push(seg);
  }
  const out = `/${segments.join("/")}`;
  return out.length > MAX_PATH_LENGTH ? null : out;
}

export interface RedirectInput {
  source: string;
  destination: string;
  type: number | string;
}
export interface ValidRedirect {
  source: string;
  /** A normalized site path, or an absolute http(s) URL as given. */
  destination: string;
  type: RedirectType;
}
export type RedirectValidation = { ok: true; value: ValidRedirect } | { ok: false; error: string };

export function validateRedirect(input: RedirectInput): RedirectValidation {
  const source = normalizePath(input.source);
  if (source === null) return { ok: false, error: "Source must be a site path such as /old-page (no domain, no '..', at most 2048 characters)." };
  const rawDest = typeof input.destination === "string" ? input.destination.trim() : "";
  const isPath = rawDest.startsWith("/") && !rawDest.startsWith("//");
  const destination = isPath ? normalizePath(rawDest) : isSafeAbsoluteUrl(rawDest) ? rawDest : null;
  if (destination === null) return { ok: false, error: "Destination must be a site path such as /new-page or an absolute http(s) URL." };
  const type = typeof input.type === "string" && /^\d{3}$/.test(input.type.trim()) ? Number(input.type) : input.type;
  if (!(REDIRECT_TYPES as readonly unknown[]).includes(type)) return { ok: false, error: "Type must be 301, 302, 307 or 308." };
  if (source === destination) return { ok: false, error: "Source and destination are the same path, which would create a redirect loop." };
  return { ok: true, value: { source, destination, type: type as RedirectType } };
}

export type RedirectChainResult = { destination: string; type: RedirectType; hops: number } | { loop: true; reason: "cycle" | "max-hops" };

const PERMANENT: ReadonlySet<number> = new Set([301, 308]);

/**
 * Follows redirects from `start` until a path has no redirect or the destination is an absolute URL.
 * `lookup` is called with normalized paths. Returns:
 * - null when `start` is not a valid path, has no redirect, or a hop points at an invalid destination;
 * - { loop: true, reason: "cycle" } when a path repeats, or reason "max-hops" when more than `maxHops` hops would
 *   be needed (browsers give up on long chains in the same way);
 * - otherwise the final destination, the number of hops, and a combined type: the hops' common type when all are
 *   equal, else 301 when every hop is permanent (301/308), else 302.
 */
export function resolveRedirectChain(
  start: string,
  lookup: (path: string) => { destination: string; type: RedirectType | number } | null | undefined,
  maxHops = 5,
): RedirectChainResult | null {
  let current = normalizePath(start);
  if (current === null) return null;
  const seen = new Set([current]);
  const types: number[] = [];
  for (;;) {
    const hit = lookup(current);
    if (!hit) break;
    if (types.length >= maxHops) return { loop: true, reason: "max-hops" };
    types.push(hit.type);
    const dest = hit.destination.trim();
    if (!(dest.startsWith("/") && !dest.startsWith("//"))) {
      if (!isSafeAbsoluteUrl(dest)) return null;
      current = dest;
      break;
    }
    const next = normalizePath(dest);
    if (next === null) return null;
    if (seen.has(next)) return { loop: true, reason: "cycle" };
    seen.add(next);
    current = next;
  }
  if (types.length === 0) return null;
  const type = (types.every((t) => t === types[0]) ? types[0] : types.every((t) => PERMANENT.has(t)) ? 301 : 302) as RedirectType;
  return { destination: current, type, hops: types.length };
}

const SLUG_MAX_LENGTH = 75;

/**
 * Up to 3 short slug candidates for a title, most descriptive first: stop words removed, at most 5, 4 and 3 words,
 * lowercase ASCII joined with hyphens, each at most 75 characters. When every word is a stop word the words are
 * kept as they are. Returns [] when the title has no ASCII-representable letters or digits.
 */
export function slugSuggestions(title: string): string[] {
  const words = asciiWords(String(title ?? ""));
  const content = words.filter((w) => !STOP_WORDS.has(w));
  const base = content.length ? content : words;
  const out: string[] = [];
  for (const n of [5, 4, 3]) {
    let slug = base.slice(0, n).join("-");
    if (slug.length > SLUG_MAX_LENGTH) slug = slug.slice(0, SLUG_MAX_LENGTH).replace(/-[^-]*$/, "") || slug.slice(0, SLUG_MAX_LENGTH);
    if (slug && !out.includes(slug)) out.push(slug);
  }
  return out;
}
