import { ok, type Database } from "@nexus-cms/core";
import { z } from "zod";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";
import { fieldDefinitionsSchema, parseFieldDefinitions, type FieldDefinition } from "./fields.ts";

export interface ContentTypeInfo {
  id: string;
  siteId: string;
  key: string;
  name: string;
  description: string | null;
  urlPrefix: string;
  hasBody: boolean;
  isBuiltin: boolean;
  sortOrder: number;
  fields: FieldDefinition[];
  entryCount: number;
}

interface TypeRow {
  id: string;
  site_id: string;
  key: string;
  name: string;
  description: string | null;
  url_prefix: string;
  has_body: boolean;
  is_builtin: boolean;
  sort_order: number;
  fields: unknown;
  entry_count: string | number;
}

const SELECT = `select t.id, t.site_id, t.key, t.name, t.description, t.url_prefix, t.has_body, t.is_builtin, t.sort_order, t.fields,
  (select count(*) from public.content_entries e where e.content_type_id = t.id) as entry_count from public.content_types t`;

const toInfo = (r: TypeRow): ContentTypeInfo => ({
  id: r.id,
  siteId: r.site_id,
  key: r.key,
  name: r.name,
  description: r.description,
  urlPrefix: r.url_prefix,
  hasBody: r.has_body,
  isBuiltin: r.is_builtin,
  sortOrder: r.sort_order,
  fields: parseFieldDefinitions(r.fields),
  entryCount: Number(r.entry_count),
});

export async function listContentTypes(db: Database, userId: string, siteId: string): Promise<ContentResult<ContentTypeInfo[]>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  const r = await db.asUser(userId, (tx) => tx.query<TypeRow>(`${SELECT} where t.site_id = $1 order by t.sort_order, t.name`, [siteId]));
  return ok(r.rows.map(toInfo));
}

export async function getContentType(db: Database, userId: string, siteId: string, key: string): Promise<ContentResult<ContentTypeInfo>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  const r = await db.asUser(userId, (tx) => tx.query<TypeRow>(`${SELECT} where t.site_id = $1 and t.key = $2`, [siteId, key]));
  return r.rows[0] ? ok(toInfo(r.rows[0])) : fail("not_found", "Content type not found");
}

const typeInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  description: z.string().trim().max(300).optional(),
  urlPrefix: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/, "The URL prefix may contain lowercase letters, digits and single hyphens")
    .max(40),
  hasBody: z.boolean().default(true),
  fields: fieldDefinitionsSchema,
});

const RESERVED_PREFIXES = new Set(["api", "assets", "dashboard", "preview", "sitemap", "robots", "feed", "search", "_next"]);

async function checkReferenceTargets(db: Database, userId: string, siteId: string, fields: FieldDefinition[]): Promise<string | null> {
  const targets = [...new Set(fields.filter((f) => f.type === "reference").map((f) => f.to!))];
  if (targets.length === 0) return null;
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ key: string }>(`select key from public.content_types where site_id = $1 and key = any($2::text[])`, [siteId, targets]),
  );
  const found = new Set(r.rows.map((x) => x.key));
  const missing = targets.filter((t) => !found.has(t));
  return missing.length ? `Reference target type does not exist: ${missing.join(", ")}` : null;
}

export async function createContentType(
  db: Database,
  userId: string,
  input: { siteId: string; key: string; name: string; description?: string; urlPrefix: string; hasBody?: boolean; fields?: unknown },
): Promise<ContentResult<{ id: string; key: string }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(input.key))
    return fail("invalid_input", "The key uses lowercase letters, digits and underscores, starting with a letter (2-41 characters)");
  const parsed = typeInput.safeParse({ ...input, fields: input.fields ?? [] });
  if (!parsed.success)
    return fail(
      "invalid_input",
      parsed.error.issues[0]?.message ?? "Invalid content type",
      parsed.error.issues.map((i) => i.message),
    );
  const v = parsed.data;
  if (v.urlPrefix === "") return fail("invalid_input", 'Custom content types need a URL prefix, for example "products"');
  if (RESERVED_PREFIXES.has(v.urlPrefix)) return fail("invalid_input", `"${v.urlPrefix}" is reserved`);
  const targetError = await checkReferenceTargets(db, userId, input.siteId, v.fields);
  if (targetError) return fail("invalid_input", targetError);
  try {
    const r = await db.asUser(userId, async (tx) => {
      const site = await tx.query<{ organization_id: string }>(`select organization_id from public.sites where id = $1`, [input.siteId]);
      if (!site.rows[0]) return null;
      return tx.query<{ id: string }>(
        `insert into public.content_types (site_id, organization_id, key, name, description, url_prefix, has_body, fields, sort_order)
         values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 200) returning id`,
        [input.siteId, site.rows[0].organization_id, input.key, v.name, v.description ?? null, v.urlPrefix, v.hasBody, JSON.stringify(v.fields)],
      );
    });
    if (!r) return fail("not_found", "Site not found");
    return ok({ id: r.rows[0]!.id, key: input.key });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage content types on this site");
    if (pgCode(e) === "23505") return fail("slug_taken", "A content type with this key or URL prefix already exists");
    throw e;
  }
}

/** Built-in types: name, description and fields can change; key, prefix rules and body setting stay. */
export async function updateContentType(
  db: Database,
  userId: string,
  input: { siteId: string; key: string; name: string; description?: string; urlPrefix?: string; hasBody?: boolean; fields: unknown },
): Promise<ContentResult<{ key: string }>> {
  const current = await getContentType(db, userId, input.siteId, input.key);
  if (!current.ok) return current;
  const t = current.value;
  const parsed = typeInput.safeParse({
    name: input.name,
    description: input.description,
    urlPrefix: t.isBuiltin ? t.urlPrefix : (input.urlPrefix ?? t.urlPrefix),
    hasBody: t.isBuiltin ? t.hasBody : (input.hasBody ?? t.hasBody),
    fields: input.fields,
  });
  if (!parsed.success)
    return fail(
      "invalid_input",
      parsed.error.issues[0]?.message ?? "Invalid content type",
      parsed.error.issues.map((i) => i.message),
    );
  const v = parsed.data;
  if (!t.isBuiltin && (v.urlPrefix === "" || RESERVED_PREFIXES.has(v.urlPrefix))) return fail("invalid_input", "Choose a different URL prefix");
  const targetError = await checkReferenceTargets(db, userId, input.siteId, v.fields);
  if (targetError) return fail("invalid_input", targetError);
  try {
    const r = await db.asUser(userId, (tx) =>
      tx.query(
        `update public.content_types set name = $3, description = $4, url_prefix = $5, has_body = $6, fields = $7::jsonb where site_id = $1 and key = $2`,
        [input.siteId, input.key, v.name, v.description ?? null, v.urlPrefix, v.hasBody, JSON.stringify(v.fields)],
      ),
    );
    return r.rowCount === 1 ? ok({ key: input.key }) : fail("forbidden", "You cannot manage content types on this site");
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage content types on this site");
    if (pgCode(e) === "23505") return fail("slug_taken", "Another type or entry already uses this address");
    throw e;
  }
}

export async function deleteContentType(db: Database, userId: string, siteId: string, key: string): Promise<ContentResult<{ deleted: true }>> {
  const current = await getContentType(db, userId, siteId, key);
  if (!current.ok) return current;
  if (current.value.isBuiltin) return fail("invalid_input", "Built-in content types cannot be deleted");
  if (current.value.entryCount > 0) return fail("invalid_input", `Delete or move the ${current.value.entryCount} entries of this type first`);
  try {
    const r = await db.asUser(userId, (tx) => tx.query(`delete from public.content_types where site_id = $1 and key = $2`, [siteId, key]));
    return r.rowCount === 1 ? ok({ deleted: true as const }) : fail("forbidden", "You cannot manage content types on this site");
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage content types on this site");
    throw e;
  }
}
