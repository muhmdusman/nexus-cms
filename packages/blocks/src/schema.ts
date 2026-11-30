import { z, type ZodType } from "zod";
import type { FieldDef } from "./types.ts";

export const DEFAULT_MAX_LENGTH = { text: 300, textarea: 5000, url: 2048 } as const;
export const DEFAULT_MAX_ITEMS = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Control characters and whitespace are never valid inside a stored URL.
const UNSAFE_CHARS = /[\u0000-\u0020\u007f-\u009f\\]/;

/**
 * Allowed: https://, http://, mailto:, tel:, or a relative path starting with
 * a single "/". Rejected: javascript:, data:, vbscript:, protocol-relative
 * "//host", backslashes, whitespace and control characters.
 */
export function isSafeUrl(value: string): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > DEFAULT_MAX_LENGTH.url) return false;
  if (UNSAFE_CHARS.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//");
  const lower = value.toLowerCase();
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    try {
      const u = new URL(value);
      return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.length > 0;
    } catch {
      return false;
    }
  }
  if (lower.startsWith("mailto:")) return /^mailto:[^\s@]+@[^\s@]+$/i.test(value.split("?")[0] ?? "");
  if (lower.startsWith("tel:")) return /^tel:\+?[0-9().\-]{3,32}$/i.test(value);
  return false;
}

export function isHttpsUrl(value: string): boolean {
  return isSafeUrl(value) && value.toLowerCase().startsWith("https://");
}

export function isAssetId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function fieldSchema(field: FieldDef): ZodType {
  const required = field.required === true;
  switch (field.kind) {
    case "text":
    case "textarea": {
      const max = field.maxLength ?? DEFAULT_MAX_LENGTH[field.kind];
      const base = z.string().trim().max(max, `${field.label} must be at most ${max} characters`);
      return required ? base.min(1, `${field.label} is required`) : base.default("");
    }
    case "url": {
      const max = field.maxLength ?? DEFAULT_MAX_LENGTH.url;
      const base = z.string().trim().max(max, `${field.label} must be at most ${max} characters`);
      if (required) {
        return base.min(1, `${field.label} is required`).refine(isSafeUrl, `${field.label} must be an https://, http://, mailto:, tel: or /relative URL`);
      }
      return base
        .refine((v) => v === "" || isSafeUrl(v), `${field.label} must be an https://, http://, mailto:, tel: or /relative URL`)
        .default("");
    }
    case "image": {
      const id = z.string().regex(UUID, `${field.label} must be a media asset id`);
      return required ? id : id.nullable().default(null);
    }
    case "select": {
      const values = (field.options ?? []).map((o) => o.value);
      const [first, ...rest] = values;
      if (first === undefined) throw new Error(`select field "${field.name}" needs options`);
      const e = z.enum([first, ...rest] as [string, ...string[]], { message: `${field.label} has an invalid value` });
      return required ? e : e.default(first);
    }
    case "number": {
      let n = z.number({ message: `${field.label} must be a number` }).finite();
      if (field.min !== undefined) n = n.min(field.min, `${field.label} must be at least ${field.min}`);
      if (field.max !== undefined) n = n.max(field.max, `${field.label} must be at most ${field.max}`);
      return required ? n : n.default(field.min ?? 0);
    }
    case "boolean":
      return required ? z.boolean() : z.boolean().default(false);
    case "list": {
      if (!field.itemFields || field.itemFields.length === 0) throw new Error(`list field "${field.name}" needs itemFields`);
      const max = field.maxItems ?? DEFAULT_MAX_ITEMS;
      const arr = z.array(schemaFromFields(field.itemFields)).max(max, `${field.label} can have at most ${max} items`);
      return required ? arr.min(1, `${field.label} needs at least one item`) : arr.default([]);
    }
  }
}

/**
 * Builds the zod object schema for a block from its field definitions, so the
 * editor form and server-side validation can never disagree. Unknown keys are
 * stripped; optional fields get defaults ("" / null / false / [] / first option / min).
 */
export function schemaFromFields(fields: FieldDef[]): ZodType {
  const shape: Record<string, ZodType> = {};
  for (const f of fields) {
    if (shape[f.name]) throw new Error(`duplicate field "${f.name}"`);
    shape[f.name] = fieldSchema(f);
  }
  return z.object(shape);
}

/** Link URL for rendering: applies the context's resolveHref (site base path) and keeps the original if unsafe. */
export function linkHref(ctx: { resolveHref?: (href: string) => string }, url: string): string {
  if (!ctx.resolveHref) return url;
  const mapped = ctx.resolveHref(url);
  return isSafeUrl(mapped) ? mapped : url;
}
