import { z } from "zod";
import { UUID_RE } from "./errors.ts";

/** Field kinds a content type can declare. Reference values are stored as relationships, not in `fields`. */
export const FIELD_TYPES = ["text", "textarea", "number", "boolean", "date", "select", "url", "media", "reference"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

const KEY_RE = /^[a-z][a-z0-9_]{0,40}$/;
const RESERVED_KEYS = new Set(["title", "slug", "summary", "document", "status", "relations", "featuredMediaId", "seo", "id"]);

export const fieldDefinitionSchema = z
  .object({
    key: z.string().regex(KEY_RE, "Field keys use lowercase letters, digits and underscores, starting with a letter"),
    label: z.string().trim().min(1).max(80),
    type: z.enum(FIELD_TYPES),
    required: z.boolean().optional(),
    hint: z.string().max(200).optional(),
    maxLength: z.number().int().min(1).max(20000).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    options: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
    to: z
      .string()
      .regex(/^[a-z][a-z0-9_]{1,62}$/)
      .optional(),
    multiple: z.boolean().optional(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (RESERVED_KEYS.has(f.key)) ctx.addIssue({ code: "custom", message: `"${f.key}" is a reserved field key` });
    if (f.type === "select" && (!f.options || f.options.length === 0)) ctx.addIssue({ code: "custom", message: `Select field "${f.key}" needs options` });
    if (f.type === "reference" && !f.to) ctx.addIssue({ code: "custom", message: `Reference field "${f.key}" needs a target type` });
    if (f.type !== "reference" && f.multiple) ctx.addIssue({ code: "custom", message: `Only reference fields can hold multiple values` });
  });
export type FieldDefinition = z.infer<typeof fieldDefinitionSchema>;

export const fieldDefinitionsSchema = z
  .array(fieldDefinitionSchema)
  .max(40)
  .superRefine((defs, ctx) => {
    const seen = new Set<string>();
    for (const d of defs) {
      if (seen.has(d.key)) ctx.addIssue({ code: "custom", message: `Duplicate field key "${d.key}"` });
      seen.add(d.key);
    }
  });

/** Parses stored definitions; unknown or broken definitions are dropped rather than crashing the editor. */
export function parseFieldDefinitions(raw: unknown): FieldDefinition[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((d) => {
    const r = fieldDefinitionSchema.safeParse(d);
    return r.success ? [r.data] : [];
  });
}

const SAFE_URL = (v: string) => /^(https?:\/\/[^\s]+|mailto:[^\s]+|\/(?!\/)[^\s]*)$/i.test(v);

function valueSchema(f: FieldDefinition): z.ZodType {
  switch (f.type) {
    case "text":
    case "textarea":
      return z
        .string()
        .trim()
        .max(f.maxLength ?? (f.type === "text" ? 300 : 5000));
    case "number": {
      let s = z.number().finite();
      if (f.min !== undefined) s = s.min(f.min);
      if (f.max !== undefined) s = s.max(f.max);
      return s;
    }
    case "boolean":
      return z.boolean();
    case "date":
      return z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
        .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date");
    case "select":
      return z.enum(f.options as [string, ...string[]]);
    case "url":
      return z.string().trim().max(2048).refine(SAFE_URL, "Use an http(s) URL, mailto: or a path starting with /");
    case "media":
      return z
        .string()
        .regex(UUID_RE, "Choose a media item")
        .transform((v) => v.toLowerCase());
    case "reference":
      return z.array(z.string().regex(UUID_RE)).max(f.multiple ? 50 : 1);
  }
}

export type FieldValues = Record<string, string | number | boolean>;

/**
 * Validates `fields` against the type's definitions. Unknown keys are dropped, empty values removed, required
 * fields enforced. Reference fields are validated separately (they are relationships).
 */
export function validateFieldValues(defs: FieldDefinition[], input: unknown): { ok: true; value: FieldValues } | { ok: false; errors: string[] } {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const value: FieldValues = {};
  const errors: string[] = [];
  for (const f of defs) {
    if (f.type === "reference") continue;
    const v = raw[f.key];
    const empty = v === undefined || v === null || v === "";
    if (empty) {
      if (f.required) errors.push(`${f.label} is required`);
      continue;
    }
    const r = valueSchema(f).safeParse(v);
    if (!r.success) errors.push(`${f.label}: ${r.error.issues[0]?.message ?? "invalid value"}`);
    else value[f.key] = r.data as string | number | boolean;
  }
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/** Validates reference selections: only declared reference fields, uuid ids, single-valued fields hold one id. */
export function validateRelationInput(
  defs: FieldDefinition[],
  input: unknown,
): { ok: true; value: Record<string, string[]> } | { ok: false; errors: string[] } {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const value: Record<string, string[]> = {};
  const errors: string[] = [];
  for (const f of defs) {
    if (f.type !== "reference" || !(f.key in raw)) continue;
    const r = valueSchema(f).safeParse(raw[f.key] ?? []);
    if (!r.success) errors.push(`${f.label}: ${r.error.issues[0]?.message ?? "invalid selection"}`);
    else value[f.key] = [...new Set((r.data as string[]).map((x) => x.toLowerCase()))];
    if (f.required && (value[f.key]?.length ?? 0) === 0) errors.push(`${f.label} is required`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/** Media asset ids referenced by `media` fields. */
export function mediaFieldIds(defs: FieldDefinition[], values: FieldValues): string[] {
  return defs.filter((d) => d.type === "media" && typeof values[d.key] === "string").map((d) => values[d.key] as string);
}
