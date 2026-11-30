import type { FieldDefinition } from "@nexus-cms/content";

/**
 * Client-side mirror of the custom field rules in @nexus-cms/content (validateFieldValues / validateRelationInput),
 * used to show errors inline and to avoid sending values the server would refuse. The server stays authoritative.
 */

/** Form state of custom fields: numbers are kept as the raw input text, booleans as booleans, the rest as strings. */
export type RawFieldValues = Record<string, string | boolean>;
export type FieldValues = Record<string, string | number | boolean>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_URL = /^(https?:\/\/[^\s]+|mailto:[^\s]+|\/(?!\/)[^\s]*)$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Stored values -> form state. */
export function toRawFields(defs: FieldDefinition[], values: FieldValues): RawFieldValues {
  const out: RawFieldValues = {};
  for (const f of defs) {
    if (f.type === "reference") continue;
    const v = values[f.key];
    if (f.type === "boolean") out[f.key] = v === true;
    else out[f.key] = v === undefined || v === null ? "" : String(v);
  }
  return out;
}

/** Form state -> values to save, plus an error message per invalid field. */
export function fromRawFields(defs: FieldDefinition[], raw: RawFieldValues): { values: FieldValues; errors: Record<string, string> } {
  const values: FieldValues = {};
  const errors: Record<string, string> = {};
  for (const f of defs) {
    if (f.type === "reference") continue;
    const v = raw[f.key];
    if (f.type === "boolean") {
      if (v === true) values[f.key] = true;
      else if (f.required) values[f.key] = false;
      continue;
    }
    const text = typeof v === "string" ? v.trim() : "";
    if (text === "") {
      if (f.required) errors[f.key] = `${f.label} is required`;
      continue;
    }
    switch (f.type) {
      case "text":
      case "textarea": {
        const max = f.maxLength ?? (f.type === "text" ? 300 : 5000);
        if (text.length > max) errors[f.key] = `${f.label} must be at most ${max} characters`;
        else values[f.key] = text;
        break;
      }
      case "number": {
        const n = Number(text);
        if (!Number.isFinite(n)) errors[f.key] = `${f.label} must be a number`;
        else if (f.min !== undefined && n < f.min) errors[f.key] = `${f.label} must be at least ${f.min}`;
        else if (f.max !== undefined && n > f.max) errors[f.key] = `${f.label} must be at most ${f.max}`;
        else values[f.key] = n;
        break;
      }
      case "date":
        if (!DATE_RE.test(text) || Number.isNaN(Date.parse(text))) errors[f.key] = `${f.label}: use YYYY-MM-DD`;
        else values[f.key] = text;
        break;
      case "select":
        if (!(f.options ?? []).includes(text)) errors[f.key] = `${f.label}: choose one of the options`;
        else values[f.key] = text;
        break;
      case "url":
        if (text.length > 2048 || !SAFE_URL.test(text)) errors[f.key] = `${f.label}: use an http(s) URL, mailto: or a path starting with /`;
        else values[f.key] = text;
        break;
      case "media":
        if (!UUID_RE.test(text)) errors[f.key] = `${f.label}: choose a media item`;
        else values[f.key] = text.toLowerCase();
        break;
    }
  }
  return { values, errors };
}

/** Required and single-value checks for reference fields. */
export function relationErrors(defs: FieldDefinition[], relations: Record<string, { id: string }[]>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of defs) {
    if (f.type !== "reference") continue;
    const n = relations[f.key]?.length ?? 0;
    if (f.required && n === 0) errors[f.key] = `${f.label} is required`;
    else if (n > (f.multiple ? 50 : 1)) errors[f.key] = f.multiple ? `${f.label}: at most 50 entries` : `${f.label}: choose one entry`;
  }
  return errors;
}

/** "inline photo.png" -> "inline photo": a starting point for alt text, the author should improve it. */
export function filenameToAlt(filename: string): string {
  return filename
    .replace(/\.[^./]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}
