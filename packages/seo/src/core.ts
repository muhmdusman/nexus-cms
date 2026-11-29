/** Shared primitives used by every module in this package. */

export type JsonLd = Record<string, unknown>;

export class InvalidStructuredDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidStructuredDataError";
  }
}

/** True for absolute http(s) URLs only. Anything else cannot be a canonical or an image URL. */
export function isAbsoluteHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// The WHATWG URL parser silently removes tabs and newlines, so "https://a.co/\nDisallow: /" parses. Text formats
// (robots.txt, XML) must never receive such a value, so the stricter check also rejects whitespace and control chars.
// eslint-disable-next-line no-control-regex
const UNSAFE_URL_CHARS = /[\s\u0000-\u001f\u007f-\u009f]/;

/** isAbsoluteHttpUrl plus: no whitespace or control characters anywhere in the string. */
export function isSafeAbsoluteUrl(value: unknown): value is string {
  return isAbsoluteHttpUrl(value) && !UNSAFE_URL_CHARS.test(value);
}

/** Escapes the five XML special characters. */
export const xmlEscape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Strict ISO 8601 calendar date or date-time ("2026-01-02", "2026-01-02T03:04:05Z", "2026-01-02T03:04+02:00"). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  if (Number.isNaN(Date.parse(value))) return false;
  // Date.parse rolls "2026-02-31" over to March; reject dates whose calendar part does not survive a round trip.
  const [y, m, d] = value.slice(0, 10).split("-").map(Number) as [number, number, number];
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}
