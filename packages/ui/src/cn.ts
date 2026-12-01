export type ClassValue = string | number | null | undefined | false | readonly ClassValue[] | Record<string, unknown>;

/**
 * Joins class names, skipping falsy values. Accepts strings, arrays and
 * `{ className: condition }` objects. It does not resolve Tailwind conflicts;
 * prefer adding classes over overriding the component's defaults.
 */
export function cn(...classes: ClassValue[]): string {
  const out: string[] = [];
  const visit = (value: ClassValue): void => {
    if (!value) return;
    if (typeof value === "string" || typeof value === "number") {
      const s = String(value).trim();
      if (s) out.push(s);
    } else if (Array.isArray(value)) {
      for (const v of value as readonly ClassValue[]) visit(v);
    } else if (typeof value === "object") {
      for (const [k, v] of Object.entries(value)) if (v) out.push(k);
    }
  };
  for (const c of classes) visit(c);
  return out.join(" ");
}
