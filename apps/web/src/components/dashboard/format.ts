/** Formatting helpers shared by dashboard server components (server-safe, no hooks). */

const dateFmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

/** "Nov 29, 2026". UTC so server and client render the same text. */
export const formatDate = (iso: string | null | undefined): string => (iso ? dateFmt.format(new Date(iso)) : "");

/** "Nov 29, 2026, 3:05 PM UTC". */
export const formatDateTime = (iso: string | null | undefined): string => (iso ? `${dateTimeFmt.format(new Date(iso))} UTC` : "");

/** "3 hours ago" style relative time against `now`. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const diff = Math.round((new Date(iso).getTime() - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(diff, "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return formatDate(iso);
}

/** Singular label for a content type name ("Posts" → "Post", "Categories" → "Category"). */
export function singular(name: string): string {
  if (/ies$/i.test(name)) return name.slice(0, -3) + "y";
  if (/(ss|us|is)$/i.test(name)) return name;
  if (/s$/i.test(name)) return name.slice(0, -1);
  return name;
}

/** Builds a URL with search params, dropping empty values. */
export function withParams(path: string, params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  const q = sp.toString();
  return q ? `${path}?${q}` : path;
}

/** First value of a search param. */
export const param = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Positive page number from a search param (default 1). */
export const pageParam = (v: string | string[] | undefined): number => {
  const n = Number(param(v));
  return Number.isInteger(n) && n > 0 && n < 100000 ? n : 1;
};
