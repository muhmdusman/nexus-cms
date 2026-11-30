/**
 * Conversion between `<input type="datetime-local">` values (wall-clock time in the browser's time zone,
 * "YYYY-MM-DDTHH:mm") and ISO 8601 instants. Pure; uses the runtime's local time zone.
 */

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const pad = (n: number): string => String(n).padStart(2, "0");

/** "2026-03-01T09:30" (local wall-clock time) -> ISO instant, or null if the value is not a real local time. */
export function localInputToIso(value: string): string | null {
  const m = LOCAL_RE.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const date = new Date(y, mo - 1, d, h, mi, s, 0);
  // Rejects overflow such as February 31st (Date would roll it into March).
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date.toISOString();
}

/** ISO instant -> "YYYY-MM-DDTHH:mm" in local time, or "" for missing/invalid input. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The earliest value to offer in a schedule picker: `leadMinutes` from `now`, rounded up to the minute. */
export function minScheduleInput(now: Date, leadMinutes = 2): string {
  const t = new Date(now.getTime() + leadMinutes * 60_000);
  if (t.getSeconds() > 0 || t.getMilliseconds() > 0) t.setMinutes(t.getMinutes() + 1, 0, 0);
  return isoToLocalInput(t.toISOString());
}
