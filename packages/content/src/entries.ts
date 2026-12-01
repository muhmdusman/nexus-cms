import { ok, type Database, type Transaction } from "@nexus-cms/core";
import { emptyDocument, extractAssetIds, isUuid, validateDocument, type Document, type ValidateOptions } from "@nexus-cms/editor";
import { z } from "zod";
import { getContentType, type ContentTypeInfo } from "./content-types.ts";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";
import { mediaFieldIds, parseFieldDefinitions, validateFieldValues, validateRelationInput, type FieldValues } from "./fields.ts";
import { slugify, SLUG_RE } from "./slug.ts";
import type { ContentError, SeoFields } from "./types.ts";

/** An autosave appends a revision only if the newest one is older than this. Publishing always checkpoints. */
const REVISION_INTERVAL_MS = 5 * 60 * 1000;

export type EntryStatus = "draft" | "scheduled" | "published" | "archived";
export type ReviewStatus = "none" | "pending" | "changes_requested";

export interface EntryListItem {
  id: string;
  typeKey: string;
  typeName: string;
  title: string;
  slug: string;
  path: string;
  status: EntryStatus;
  reviewStatus: ReviewStatus;
  updatedAt: string;
  publishedAt: string | null;
  scheduledFor: string | null;
  author: { id: string; email: string; name: string | null } | null;
  hasUnpublishedChanges: boolean;
}

export interface RelatedEntry {
  id: string;
  title: string;
  typeKey: string;
  status: string;
}

export interface EntryDetail extends EntryListItem {
  siteId: string;
  organizationId: string;
  orgSlug: string;
  siteSlug: string;
  type: ContentTypeInfo;
  summary: string | null;
  document: Document;
  fields: FieldValues;
  relations: Record<string, RelatedEntry[]>;
  featuredMediaId: string | null;
  seo: SeoFields;
  reviewNote: string | null;
  unpublishAt: string | null;
  versionCount: number;
  canEdit: boolean;
  canPublish: boolean;
}

/** Extra validation hooks supplied by the host (the web app passes the block registry). */
export interface EntryOptions {
  validateBlock?: NonNullable<ValidateOptions["validateBlock"]>;
}

const pathOf = (prefix: string, slug: string): string => `/${prefix ? `${prefix}/` : ""}${slug}`;

// ---------------------------------------------------------------------------- listing

export interface ListEntriesInput {
  siteId: string;
  type?: string | undefined;
  status?: "active" | "draft" | "published" | "scheduled" | "archived" | "review" | "all" | undefined;
  q?: string | undefined;
  authorId?: string | undefined;
  sort?: "updated" | "created" | "title" | "published" | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

const SORTS = { updated: "e.updated_at", created: "e.created_at", title: "lower(e.title)", published: "e.published_at" } as const;

export async function listEntries(
  db: Database,
  userId: string,
  input: ListEntriesInput,
): Promise<ContentResult<{ items: EntryListItem[]; total: number; page: number; pageSize: number; pageCount: number }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  const pageSize = Math.min(Math.max(Math.trunc(input.pageSize ?? 25), 1), 100);
  const page = Math.max(Math.trunc(input.page ?? 1), 1);
  const where: string[] = ["e.site_id = $1"];
  const params: unknown[] = [input.siteId];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace("?", `$${params.length}`));
  };
  if (input.type) add("t.key = ?", input.type);
  switch (input.status ?? "active") {
    case "active":
      where.push("e.status <> 'archived'");
      break;
    case "review":
      where.push("e.review_status = 'pending' and e.status <> 'archived'");
      break;
    case "all":
      break;
    default:
      add("e.status = ?::public.content_status", input.status);
  }
  const q = input.q?.trim();
  if (q) {
    params.push(`%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
    where.push(`(e.title ilike $${params.length} or e.slug ilike $${params.length})`);
  }
  if (input.authorId && UUID_RE.test(input.authorId)) add("e.created_by = ?", input.authorId);
  const order = `${SORTS[input.sort ?? "updated"]} ${input.dir === "asc" ? "asc" : "desc"} nulls last, e.id`;
  params.push(pageSize, (page - 1) * pageSize);
  const r = await db.asUser(userId, (tx) =>
    tx.query<EntryRow & { total: string }>(
      `${ENTRY_LIST_SELECT} where ${where.join(" and ")} order by ${order} limit $${params.length - 1} offset $${params.length}`,
      params,
    ),
  );
  const total = Number(r.rows[0]?.total ?? 0);
  return ok({ items: r.rows.map(toListItem), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) });
}

interface EntryRow {
  id: string;
  type_key: string;
  type_name: string;
  title: string;
  slug: string;
  route_prefix: string;
  status: EntryStatus;
  review_status: ReviewStatus;
  updated_at: Date;
  published_at: Date | null;
  scheduled_for: Date | null;
  author_id: string | null;
  author_email: string | null;
  author_name: string | null;
  unpublished_changes: boolean;
}

const ENTRY_LIST_SELECT = `select e.id, t.key as type_key, t.name as type_name, e.title, e.slug, e.route_prefix, e.status, e.review_status,
  e.updated_at, e.published_at, e.scheduled_for, e.created_by as author_id, p.email::text as author_email, p.display_name as author_name,
  (e.status = 'published' and e.updated_at > coalesce((select v.published_at from public.content_versions v where v.id = e.published_version_id), 'infinity'::timestamptz)) as unpublished_changes,
  count(*) over () as total
  from public.content_entries e
  join public.content_types t on t.id = e.content_type_id
  left join public.profiles p on p.id = e.created_by`;

const toListItem = (r: EntryRow): EntryListItem => ({
  id: r.id,
  typeKey: r.type_key,
  typeName: r.type_name,
  title: r.title,
  slug: r.slug,
  path: pathOf(r.route_prefix, r.slug),
  status: r.status,
  reviewStatus: r.review_status,
  updatedAt: r.updated_at.toISOString(),
  publishedAt: r.published_at?.toISOString() ?? null,
  scheduledFor: r.scheduled_for?.toISOString() ?? null,
  author: r.author_id && r.author_email ? { id: r.author_id, email: r.author_email, name: r.author_name } : null,
  hasUnpublishedChanges: r.unpublished_changes,
});

/** Lightweight search used by reference pickers. Returns entries of `typeKey` in the site, any status except archived. */
export async function searchEntries(
  db: Database,
  userId: string,
  input: { siteId: string; typeKey: string; q?: string; limit?: number },
): Promise<RelatedEntry[]> {
  if (!UUID_RE.test(input.siteId)) return [];
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; title: string; key: string; status: string }>(
      `select e.id, e.title, t.key, e.status from public.content_entries e join public.content_types t on t.id = e.content_type_id
        where e.site_id = $1 and t.key = $2 and e.status <> 'archived' and ($3::text is null or e.title ilike '%' || $3 || '%')
        order by lower(e.title) limit $4`,
      [input.siteId, input.typeKey, input.q?.trim() ? input.q.trim().replace(/[%_\\]/g, (m) => `\\${m}`) : null, Math.min(input.limit ?? 20, 50)],
    ),
  );
  return r.rows.map((x) => ({ id: x.id, title: x.title, typeKey: x.key, status: x.status }));
}

// ---------------------------------------------------------------------------- create

export async function createEntry(
  db: Database,
  userId: string,
  input: { siteId: string; typeKey: string; title: string; slug?: string; summary?: string; document?: unknown; fields?: unknown },
  options: EntryOptions = {},
): Promise<ContentResult<{ id: string; slug: string; path: string }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  const title = input.title.trim();
  if (title.length < 1 || title.length > 200) return fail("invalid_input", "Title must be 1-200 characters");
  if (input.slug !== undefined && input.slug !== "" && !SLUG_RE.test(input.slug))
    return fail("invalid_input", "Slug may contain lowercase letters, digits and single hyphens");
  const type = await getContentType(db, userId, input.siteId, input.typeKey);
  if (!type.ok) return type.error.code === "not_found" ? fail("forbidden", "You cannot create content on this site") : type;
  let doc: Document | null = type.value.hasBody ? emptyDocument() : null;
  if (input.document !== undefined && type.value.hasBody) {
    const d = validateDocument(input.document, options);
    if (!d.ok) return fail("invalid_document", "The document contains content that is not allowed", d.errors);
    doc = d.value;
  }
  const fields = validateFieldValues(type.value.fields, input.fields ?? {});
  if (!fields.ok) return fail("invalid_input", fields.errors[0] ?? "Invalid fields", fields.errors);
  const summary = input.summary?.trim() ? input.summary.trim().slice(0, 1000) : null;

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const created = await db.asUser(userId, async (tx) => {
        const base = input.slug || slugify(title) || "untitled";
        let slug = base;
        if (!input.slug) {
          const taken = await tx.query<{ slug: string }>(
            `select slug from public.content_entries where site_id = $1 and route_prefix = $2 and locale = 'en' and (slug = $3 or slug like $3 || '-%')`,
            [input.siteId, type.value.urlPrefix, base],
          );
          const used = new Set(taken.rows.map((r) => r.slug));
          for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
        }
        const r = await tx.query<{ id: string }>(
          `insert into public.content_entries (site_id, organization_id, content_type_id, slug, title, summary, document, fields, created_by, author_id, last_edited_by)
           select $1, s.organization_id, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $8, $8 from public.sites s where s.id = $1 returning id`,
          [input.siteId, type.value.id, slug, title, summary, doc ? JSON.stringify(doc) : null, JSON.stringify(fields.value), userId],
        );
        if (!r.rows[0]) return null;
        await syncMediaUsage(tx, r.rows[0].id, input.siteId, doc, null, null, mediaFieldIds(type.value.fields, fields.value));
        return { id: r.rows[0].id, slug };
      });
      if (!created) return fail("forbidden", "You cannot create content on this site");
      return ok({ ...created, path: pathOf(type.value.urlPrefix, created.slug) });
    } catch (e) {
      if (pgCode(e) === "42501") return fail("forbidden", "You cannot create content on this site");
      if (pgCode(e) === "23505") {
        if (input.slug) return fail("slug_taken", "Another entry already uses this address");
        continue;
      }
      if (pgCode(e) === "23503") return fail("invalid_input", "A referenced media item does not exist in this site");
      throw e;
    }
  }
  return fail("slug_taken", "Could not allocate a unique address");
}

// ---------------------------------------------------------------------------- read

interface DetailRow {
  id: string;
  site_id: string;
  organization_id: string;
  org_slug: string;
  site_slug: string;
  type_key: string;
  title: string;
  slug: string;
  route_prefix: string;
  summary: string | null;
  status: EntryStatus;
  review_status: ReviewStatus;
  review_note: string | null;
  document: unknown;
  fields: Record<string, unknown> | null;
  featured_media_id: string | null;
  updated_at: Date;
  published_at: Date | null;
  scheduled_for: Date | null;
  author_id: string | null;
  author_email: string | null;
  author_name: string | null;
  unpublished_changes: boolean;
  version_count: string;
  can_edit: boolean;
  can_publish: boolean;
  unpublish_at: Date | null;
  seo_title: string | null;
  meta_description: string | null;
  canonical_url: string | null;
  robots_index: boolean | null;
  robots_follow: boolean | null;
  og_image_media_id: string | null;
  focus_keyword: string | null;
}

export async function getEntry(db: Database, userId: string, entryId: string, options: EntryOptions = {}): Promise<ContentResult<EntryDetail>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  const data = await db.asUser(userId, async (tx) => {
    const res = await tx.query<DetailRow>(
      `select e.id, e.site_id, e.organization_id, o.slug::text as org_slug, s.slug::text as site_slug, t.key as type_key,
              e.title, e.slug, e.route_prefix, e.summary, e.status, e.review_status, e.review_note, e.document, e.fields, e.featured_media_id,
              e.updated_at, e.published_at, e.scheduled_for, e.created_by as author_id, p.email::text as author_email, p.display_name as author_name,
              (e.status = 'published' and e.updated_at > coalesce((select v.published_at from public.content_versions v where v.id = e.published_version_id), 'infinity'::timestamptz)) as unpublished_changes,
              (select count(*) from public.content_versions v where v.entry_id = e.id) as version_count,
              private.can_edit_entry(e.id) as can_edit, private.can_publish_entry(e.id) as can_publish,
              (select run_at from public.publishing_schedules ps where ps.entry_id = e.id and ps.action = 'unpublish' and ps.status = 'queued') as unpublish_at,
              m.seo_title, m.meta_description, m.canonical_url, m.robots_index, m.robots_follow, m.og_image_media_id, m.focus_keyword
         from public.content_entries e
         join public.content_types t on t.id = e.content_type_id
         join public.sites s on s.id = e.site_id
         join public.organizations o on o.id = e.organization_id
         left join public.profiles p on p.id = e.created_by
         left join public.seo_metadata m on m.entry_id = e.id
        where e.id = $1`,
      [entryId],
    );
    const row = res.rows[0];
    if (!row) return null;
    const rel = await tx.query<{ relation: string; id: string; title: string; key: string; status: string }>(
      `select r.relation, x.id, x.title, t.key, x.status from public.content_relationships r
         join public.content_entries x on x.id = r.to_entry_id join public.content_types t on t.id = x.content_type_id
        where r.from_entry_id = $1 order by r.relation, r.position, r.created_at`,
      [entryId],
    );
    return { row, rel: rel.rows };
  });
  if (!data) return fail("not_found", "Entry not found");
  const r = data.row;
  const type = await getContentType(db, userId, r.site_id, r.type_key);
  if (!type.ok) return fail("not_found", "Entry not found");
  let document: Document = emptyDocument();
  if (r.document !== null) {
    const d = validateDocument(r.document, options);
    if (!d.ok) return fail("invalid_document", "The stored document is not valid for this version of NEXUS", d.errors);
    document = d.value;
  }
  const relations: Record<string, RelatedEntry[]> = {};
  for (const x of data.rel) (relations[x.relation] ??= []).push({ id: x.id, title: x.title, typeKey: x.key, status: x.status });
  const fields = validateFieldValues(type.value.fields, r.fields ?? {});
  return ok({
    ...toListItem({ ...r, type_name: type.value.name }),
    siteId: r.site_id,
    organizationId: r.organization_id,
    orgSlug: r.org_slug,
    siteSlug: r.site_slug,
    type: type.value,
    summary: r.summary,
    document,
    fields: fields.ok ? fields.value : {},
    relations,
    featuredMediaId: r.featured_media_id,
    reviewNote: r.review_note,
    unpublishAt: r.unpublish_at?.toISOString() ?? null,
    versionCount: Number(r.version_count),
    canEdit: r.can_edit,
    canPublish: r.can_publish,
    seo: {
      seoTitle: r.seo_title,
      metaDescription: r.meta_description,
      canonicalUrl: r.canonical_url,
      robotsIndex: r.robots_index ?? true,
      robotsFollow: r.robots_follow ?? true,
      ogImageMediaId: r.og_image_media_id,
      focusKeyword: r.focus_keyword,
    },
  });
}

// ---------------------------------------------------------------------------- save

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const uuid = z.string().regex(UUID_RE);
export const seoInputSchema = z.object({
  seoTitle: optionalText(200),
  metaDescription: optionalText(500),
  canonicalUrl: z
    .string()
    .trim()
    .max(2048)
    .refine((v) => v === "" || /^https?:\/\/[^\s]+$/i.test(v), "Canonical URL must be an absolute http(s) URL")
    .nullable()
    .optional(),
  robotsIndex: z.boolean().optional(),
  robotsFollow: z.boolean().optional(),
  ogImageMediaId: uuid.nullable().optional(),
  focusKeyword: optionalText(100),
});

const saveSchema = z.object({
  entryId: uuid,
  title: z.string().trim().min(1, "Title is required").max(200),
  slug: z.string().trim().min(1).max(80).regex(SLUG_RE, "Slug may contain lowercase letters, digits and single hyphens").optional(),
  summary: z.string().trim().max(1000).nullable().optional(),
  document: z.unknown().optional(),
  fields: z.record(z.string(), z.unknown()).optional(),
  relations: z.record(z.string(), z.array(z.string())).optional(),
  featuredMediaId: uuid.nullable().optional(),
  seo: seoInputSchema.optional(),
  /** `updatedAt` last returned to this client. If the row moved since, the save is refused (lost-update protection). */
  baseUpdatedAt: z.string().optional(),
});
export type SaveEntryInput = z.input<typeof saveSchema>;

/**
 * Saves the working copy. Validates the document (the XSS boundary) and the fields against the content type,
 * refuses stale writes, keeps SEO, relationships and the media-usage index in step, and checkpoints a revision
 * at most every few minutes. Fields not present in the input are left unchanged.
 */
export async function saveEntry(
  db: Database,
  userId: string,
  raw: SaveEntryInput,
  options: EntryOptions = {},
): Promise<ContentResult<{ updatedAt: string; slug: string; path: string }>> {
  const parsed = saveSchema.safeParse(raw);
  if (!parsed.success)
    return fail(
      "invalid_input",
      parsed.error.issues[0]?.message ?? "Invalid input",
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    );
  const input = parsed.data;

  try {
    return await db.asUser(userId, async (tx): Promise<ContentResult<{ updatedAt: string; slug: string; path: string }>> => {
      const cur = await tx.query<{
        site_id: string;
        organization_id: string;
        slug: string;
        route_prefix: string;
        type_key: string;
        document: unknown;
        fields: Record<string, unknown>;
        featured_media_id: string | null;
        fresh: boolean | null;
      }>(
        `select e.site_id, e.organization_id, e.slug, e.route_prefix, t.key as type_key, e.document, e.fields, e.featured_media_id,
                case when $2::text is null then null else date_trunc('milliseconds', e.updated_at) = date_trunc('milliseconds', $2::timestamptz) end as fresh
           from public.content_entries e join public.content_types t on t.id = e.content_type_id where e.id = $1 for update of e`,
        [input.entryId, input.baseUpdatedAt ?? null],
      );
      const row = cur.rows[0];
      if (!row) return fail(...(await visibleButLocked(tx, input.entryId)));
      if (row.fresh === false) return fail("conflict", "This entry was changed somewhere else. Reload to see the latest version.");

      const typeRes = await tx.query<{ fields: unknown; has_body: boolean }>(
        `select fields, has_body from public.content_types where site_id = $1 and key = $2`,
        [row.site_id, row.type_key],
      );
      const defs = parseFieldDefinitions(typeRes.rows[0]?.fields);
      const hasBody = typeRes.rows[0]?.has_body ?? true;

      let doc: Document | null = null;
      if (hasBody) {
        const d = validateDocument(input.document ?? row.document ?? emptyDocument(), options);
        if (!d.ok) return fail("invalid_document", "The document contains content that is not allowed", d.errors);
        doc = d.value;
      }
      const fields = validateFieldValues(defs, input.fields ?? row.fields ?? {});
      if (!fields.ok) return fail("invalid_input", fields.errors[0] ?? "Invalid fields", fields.errors);
      const relations = validateRelationInput(defs, input.relations ?? {});
      if (!relations.ok) return fail("invalid_input", relations.errors[0] ?? "Invalid selection", relations.errors);

      const slug = input.slug ?? row.slug;
      const featured = input.featuredMediaId === undefined ? row.featured_media_id : input.featuredMediaId;
      const upd = await tx.query<{ updated_at: Date }>(
        `update public.content_entries set title = $2, slug = $3, document = $4::jsonb, featured_media_id = $5, fields = $6::jsonb,
                summary = case when $7::boolean then $8 else summary end, last_edited_by = $9,
                review_status = case when review_status = 'changes_requested' then 'none' else review_status end
          where id = $1 returning updated_at`,
        [
          input.entryId,
          input.title,
          slug,
          doc ? JSON.stringify(doc) : null,
          featured,
          JSON.stringify(fields.value),
          input.summary !== undefined,
          input.summary?.trim() || null,
          userId,
        ],
      );
      if (upd.rowCount === 0) return fail("forbidden", "You cannot edit this entry");

      if (input.seo) await upsertSeo(tx, input.entryId, row, input.seo);
      for (const [key, ids] of Object.entries(relations.value)) {
        const def = defs.find((d) => d.key === key)!;
        await tx.query(`delete from public.content_relationships where from_entry_id = $1 and relation = $2`, [input.entryId, key]);
        if (ids.length === 0) continue;
        const inserted = await tx.query(
          `insert into public.content_relationships (site_id, organization_id, from_entry_id, to_entry_id, relation, position)
           select $2, $3, $1, x.id, $4, array_position($5::uuid[], x.id)
             from public.content_entries x join public.content_types t on t.id = x.content_type_id
            where x.site_id = $2 and x.id = any($5::uuid[]) and t.key = $6 and x.id <> $1`,
          [input.entryId, row.site_id, row.organization_id, key, ids, def.to],
        );
        if (inserted.rowCount !== ids.length)
          return rollbackWith(tx, fail("invalid_input", `${def.label}: some selected entries do not exist or have the wrong type`));
      }
      await syncMediaUsage(tx, input.entryId, row.site_id, doc, featured, input.seo?.ogImageMediaId ?? null, mediaFieldIds(defs, fields.value));
      await checkpointRevision(tx, input.entryId, row, input.title, input.summary?.trim() || null, fields.value, doc, userId, false);
      return ok({ updatedAt: upd.rows[0]!.updated_at.toISOString(), slug, path: pathOf(row.route_prefix, slug) });
    });
  } catch (e) {
    if (e instanceof RollbackSignal) return e.result as ContentResult<never>;
    return mapWriteError(e);
  }
}

/** Throwing aborts the surrounding transaction; the result is returned to the caller unchanged. */
class RollbackSignal extends Error {
  readonly result: unknown;
  constructor(result: unknown) {
    super("rollback");
    this.result = result;
  }
}
function rollbackWith(_tx: Transaction, result: unknown): never {
  throw new RollbackSignal(result);
}

type Scope = { site_id: string; organization_id: string };

async function upsertSeo(tx: Transaction, entryId: string, scope: Scope, seo: z.infer<typeof seoInputSchema>): Promise<void> {
  const blank = (v: string | null | undefined): string | null => (v === undefined || v === null || v.trim() === "" ? null : v.trim());
  await tx.query(
    `insert into public.seo_metadata (entry_id, site_id, organization_id, seo_title, meta_description, canonical_url, robots_index, robots_follow, og_image_media_id, focus_keyword)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (entry_id) do update set seo_title = excluded.seo_title, meta_description = excluded.meta_description, canonical_url = excluded.canonical_url,
       robots_index = excluded.robots_index, robots_follow = excluded.robots_follow, og_image_media_id = excluded.og_image_media_id, focus_keyword = excluded.focus_keyword`,
    [
      entryId,
      scope.site_id,
      scope.organization_id,
      blank(seo.seoTitle),
      blank(seo.metaDescription),
      blank(seo.canonicalUrl),
      seo.robotsIndex ?? true,
      seo.robotsFollow ?? true,
      seo.ogImageMediaId ?? null,
      blank(seo.focusKeyword),
    ],
  );
}

/** Uuid strings nested anywhere inside block data (image fields of blocks hold media asset ids). */
function blockDataIds(doc: Document | null): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, depth: number): void => {
    if (depth > 8) return;
    if (typeof v === "string" && isUuid(v)) out.add(v.toLowerCase());
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  const visit = (n: Document["content"][number]): void => {
    if (n.type === "block") walk(n.attrs?.data, 0);
    n.content?.forEach(visit);
  };
  doc?.content.forEach(visit);
  return [...out];
}

/**
 * Keeps media_usage equal to the set of assets the entry references. Direct references (body images, videos,
 * attachments, featured and social images, media fields) must exist in this site; ids found inside block data
 * are kept only if they are media of this site.
 */
async function syncMediaUsage(
  tx: Transaction,
  entryId: string,
  siteId: string,
  doc: Document | null,
  featured: string | null,
  og: string | null,
  fieldMedia: string[],
): Promise<void> {
  const direct: Array<[string, string]> = doc ? extractAssetIds(doc).map((a): [string, string] => [a, "body"]) : [];
  if (featured) direct.push([featured, "featured"]);
  if (og) direct.push([og, "og"]);
  for (const m of fieldMedia) direct.push([m, "field"]);
  // Ids that no longer exist (deleted media) are ignored; the renderer omits them. Media of another site is refused.
  const visible = direct.length
    ? await tx.query<{ id: string; site_id: string }>(`select id, site_id from public.media_assets where id = any($1::uuid[])`, [direct.map((d) => d[0])])
    : { rows: [] };
  const siteOf = new Map(visible.rows.map((r) => [r.id, r.site_id]));
  if (visible.rows.some((r) => r.site_id !== siteId)) throw Object.assign(new Error("media from another site"), { code: "23503" });
  const wanted = direct.filter(([id]) => siteOf.has(id));
  const blockIds = blockDataIds(doc);
  if (blockIds.length) {
    const found = await tx.query<{ id: string }>(`select id from public.media_assets where site_id = $1 and id = any($2::uuid[])`, [siteId, blockIds]);
    for (const f of found.rows) wanted.push([f.id, "block"]);
  }
  await tx.query(
    `delete from public.media_usage where entry_id = $1 and not exists (
       select 1 from unnest($2::uuid[], $3::text[]) as w(asset, path) where w.asset = media_usage.asset_id and w.path = media_usage.field_path)`,
    [entryId, wanted.map((w) => w[0]), wanted.map((w) => w[1])],
  );
  for (const [asset, path] of wanted) {
    await tx.query(
      `insert into public.media_usage (asset_id, entry_id, site_id, organization_id, field_path)
       select $1, $2, e.site_id, e.organization_id, $3 from public.content_entries e where e.id = $2
       on conflict (asset_id, entry_id, field_path) do nothing`,
      [asset, entryId, path],
    );
  }
}

async function checkpointRevision(
  tx: Transaction,
  entryId: string,
  scope: Scope,
  title: string,
  summary: string | null,
  fields: FieldValues,
  doc: Document | null,
  userId: string,
  force: boolean,
): Promise<void> {
  const last = await tx.query<{ created_at: Date }>(
    `select created_at from public.content_revisions where entry_id = $1 order by revision_number desc limit 1`,
    [entryId],
  );
  const lastAt = last.rows[0]?.created_at;
  if (!force && lastAt && Date.now() - lastAt.getTime() < REVISION_INTERVAL_MS) return;
  await tx.query(
    `insert into public.content_revisions (entry_id, site_id, organization_id, revision_number, title, summary, fields, document, created_by)
     values ($1, $2, $3, (select coalesce(max(revision_number), 0) + 1 from public.content_revisions where entry_id = $1), $4, $5, $6::jsonb, $7::jsonb, $8)`,
    [entryId, scope.site_id, scope.organization_id, title, summary, JSON.stringify(fields), doc ? JSON.stringify(doc) : null, userId],
  );
}

// ---------------------------------------------------------------------------- publishing workflow

export async function publishEntry(
  db: Database,
  userId: string,
  entryId: string,
  options: EntryOptions = {},
): Promise<ContentResult<{ versionId: string; path: string }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    return await db.asUser(userId, async (tx): Promise<ContentResult<{ versionId: string; path: string }>> => {
      const r = await tx.query<{
        site_id: string;
        organization_id: string;
        title: string;
        slug: string;
        route_prefix: string;
        summary: string | null;
        fields: FieldValues;
        document: unknown;
        status: string;
      }>(`select site_id, organization_id, title, slug, route_prefix, summary, fields, document, status from public.content_entries where id = $1 for update`, [
        entryId,
      ]);
      const e = r.rows[0];
      if (!e) return fail("not_found", "Entry not found");
      if (e.title.trim() === "" || e.slug === "") return fail("invalid_input", "An entry needs a title and an address before it can be published");
      let doc: Document | null = null;
      if (e.document !== null) {
        const d = validateDocument(e.document, options);
        if (!d.ok) return fail("invalid_document", "The document contains content that is not allowed", d.errors);
        doc = d.value;
      }
      await checkpointRevision(tx, entryId, e, e.title, e.summary, e.fields ?? {}, doc, userId, true);
      const v = await tx.query<{ id: string }>(`select public.publish_entry($1) as id`, [entryId]);
      return ok({ versionId: v.rows[0]!.id, path: pathOf(e.route_prefix, e.slug) });
    });
  } catch (e) {
    return mapWriteError(e);
  }
}

/** Takes a published entry offline immediately (back to draft). Needs publish permission. */
export async function unpublishEntry(db: Database, userId: string, entryId: string): Promise<ContentResult<{ status: "draft" }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    const n = await db.asUser(userId, async (tx) => {
      const u = await tx.query(`update public.content_entries set status = 'draft' where id = $1 and status = 'published'`, [entryId]);
      if (u.rowCount === 1) {
        await tx.query(`delete from public.publishing_schedules where entry_id = $1 and action = 'unpublish' and status = 'queued'`, [entryId]);
        await audit(tx, entryId, "content.unpublish");
      }
      return u.rowCount;
    });
    return n === 1 ? ok({ status: "draft" as const }) : fail("not_found", "Published entry not found");
  } catch (e) {
    return mapWriteError(e);
  }
}

export async function requestReview(db: Database, userId: string, entryId: string, note?: string): Promise<ContentResult<{ reviewStatus: "pending" }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    const n = await db.asUser(userId, async (tx) => {
      const u = await tx.query(
        `update public.content_entries set review_status = 'pending', review_note = $2, review_requested_at = now(), review_requested_by = $3
          where id = $1 and status <> 'archived'`,
        [entryId, note?.trim().slice(0, 2000) || null, userId],
      );
      if (u.rowCount === 1) await audit(tx, entryId, "content.review_requested");
      return u.rowCount;
    });
    return n === 1 ? ok({ reviewStatus: "pending" as const }) : fail("forbidden", "You cannot submit this entry for review");
  } catch (e) {
    return mapWriteError(e);
  }
}

export async function requestChanges(
  db: Database,
  userId: string,
  entryId: string,
  note: string,
): Promise<ContentResult<{ reviewStatus: "changes_requested" }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  if (!note.trim()) return fail("invalid_input", "Explain what should change");
  try {
    const n = await db.asUser(userId, async (tx) => {
      const u = await tx.query(
        `update public.content_entries set review_status = 'changes_requested', review_note = $2 where id = $1 and review_status = 'pending'`,
        [entryId, note.trim().slice(0, 2000)],
      );
      if (u.rowCount === 1) await audit(tx, entryId, "content.changes_requested");
      return u.rowCount;
    });
    return n === 1 ? ok({ reviewStatus: "changes_requested" as const }) : fail("not_found", "No pending review for this entry");
  } catch (e) {
    return mapWriteError(e);
  }
}

const MIN_SCHEDULE_LEAD_MS = 60_000;

/**
 * Schedules publishing. A draft becomes "scheduled"; an already published entry keeps serving its current
 * version and the new version goes live at `at`. Permissions are checked now and again when it runs.
 */
export async function schedulePublish(db: Database, userId: string, entryId: string, at: Date, now = new Date()): Promise<ContentResult<{ runAt: string }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  if (Number.isNaN(at.getTime()) || at.getTime() < now.getTime() + MIN_SCHEDULE_LEAD_MS)
    return fail("invalid_input", "Choose a time at least a minute in the future");
  if (at.getTime() > now.getTime() + 366 * 24 * 3600 * 1000) return fail("invalid_input", "Schedules can be at most a year ahead");
  try {
    return await db.asUser(userId, async (tx) => {
      const e = await tx.query<{ status: string; site_id: string; organization_id: string }>(
        `select status, site_id, organization_id from public.content_entries where id = $1 for update`,
        [entryId],
      );
      const row = e.rows[0];
      if (!row) return fail("not_found", "Entry not found");
      if (row.status === "archived") return fail("invalid_input", "Restore the entry before scheduling it");
      await tx.query(`delete from public.publishing_schedules where entry_id = $1 and action = 'publish' and status = 'queued'`, [entryId]);
      await tx.query(
        `insert into public.publishing_schedules (entry_id, site_id, organization_id, action, run_at, created_by) values ($1, $2, $3, 'publish', $4, $5)`,
        [entryId, row.site_id, row.organization_id, at, userId],
      );
      if (row.status !== "published") await tx.query(`update public.content_entries set status = 'scheduled', scheduled_for = $2 where id = $1`, [entryId, at]);
      else await tx.query(`update public.content_entries set scheduled_for = $2 where id = $1`, [entryId, at]);
      await audit(tx, entryId, "content.scheduled", { action: "publish", at: at.toISOString() });
      return ok({ runAt: at.toISOString() });
    });
  } catch (e) {
    return mapWriteError(e);
  }
}

export async function scheduleUnpublish(db: Database, userId: string, entryId: string, at: Date, now = new Date()): Promise<ContentResult<{ runAt: string }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  if (Number.isNaN(at.getTime()) || at.getTime() < now.getTime() + MIN_SCHEDULE_LEAD_MS)
    return fail("invalid_input", "Choose a time at least a minute in the future");
  if (at.getTime() > now.getTime() + 366 * 24 * 3600 * 1000) return fail("invalid_input", "Schedules can be at most a year ahead");
  try {
    return await db.asUser(userId, async (tx) => {
      const e = await tx.query<{ status: string; site_id: string; organization_id: string }>(
        `select status, site_id, organization_id from public.content_entries where id = $1`,
        [entryId],
      );
      const row = e.rows[0];
      if (!row) return fail("not_found", "Entry not found");
      if (row.status !== "published" && row.status !== "scheduled")
        return fail("invalid_input", "Only published or scheduled entries can be scheduled to go offline");
      await tx.query(`delete from public.publishing_schedules where entry_id = $1 and action = 'unpublish' and status = 'queued'`, [entryId]);
      await tx.query(
        `insert into public.publishing_schedules (entry_id, site_id, organization_id, action, run_at, created_by) values ($1, $2, $3, 'unpublish', $4, $5)`,
        [entryId, row.site_id, row.organization_id, at, userId],
      );
      await audit(tx, entryId, "content.scheduled", { action: "unpublish", at: at.toISOString() });
      return ok({ runAt: at.toISOString() });
    });
  } catch (e) {
    return mapWriteError(e);
  }
}

export async function cancelSchedule(
  db: Database,
  userId: string,
  entryId: string,
  action: "publish" | "unpublish",
): Promise<ContentResult<{ cancelled: true }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    return await db.asUser(userId, async (tx) => {
      const d = await tx.query(`delete from public.publishing_schedules where entry_id = $1 and action = $2 and status = 'queued'`, [entryId, action]);
      if (d.rowCount === 0) return fail("not_found", "Nothing is scheduled");
      if (action === "publish")
        await tx.query(
          `update public.content_entries set status = case when status = 'scheduled' then 'draft' else status end, scheduled_for = null where id = $1`,
          [entryId],
        );
      return ok({ cancelled: true as const });
    });
  } catch (e) {
    return mapWriteError(e);
  }
}

export interface ScheduleRunResult {
  scheduleId: string;
  entryId: string;
  action: "publish" | "unpublish";
  outcome: "done" | "failed";
  error?: string;
}

/**
 * Runs due schedules (worker). Each action runs as the person who scheduled it, so a revoked permission or a
 * removed member stops the schedule instead of publishing with the worker's privileges.
 */
export async function runDueSchedules(db: Database, options: EntryOptions & { now?: Date; limit?: number } = {}): Promise<ScheduleRunResult[]> {
  const due = await db.asService((tx) =>
    tx.query<{ id: string; entry_id: string; action: "publish" | "unpublish"; created_by: string | null }>(
      `update public.publishing_schedules set status = 'running'
        where id in (select id from public.publishing_schedules where status = 'queued' and run_at <= $1 order by run_at limit $2 for update skip locked)
        returning id, entry_id, action, created_by`,
      [options.now ?? new Date(), options.limit ?? 20],
    ),
  );
  const results: ScheduleRunResult[] = [];
  for (const s of due.rows) {
    let error: string | undefined;
    if (!s.created_by) error = "The person who scheduled this no longer exists";
    else if (s.action === "publish") {
      const r = await publishEntry(db, s.created_by, s.entry_id, options);
      if (!r.ok) error = r.error.message;
    } else {
      const r = await unpublishEntry(db, s.created_by, s.entry_id);
      if (!r.ok && r.error.code !== "not_found") error = r.error.message;
    }
    await db.asService(async (tx) => {
      if (error) {
        await tx.query(`update public.publishing_schedules set status = 'failed', last_error = $2 where id = $1`, [s.id, error.slice(0, 500)]);
        if (s.action === "publish")
          await tx.query(
            `update public.content_entries set status = case when status = 'scheduled' then 'draft' else status end, scheduled_for = null where id = $1`,
            [s.entry_id],
          );
      } else {
        await tx.query(`delete from public.publishing_schedules where id = $1`, [s.id]);
      }
    });
    results.push({ scheduleId: s.id, entryId: s.entry_id, action: s.action, outcome: error ? "failed" : "done", ...(error ? { error } : {}) });
  }
  return results;
}

// ---------------------------------------------------------------------------- archive, restore, duplicate, delete

export async function archiveEntry(db: Database, userId: string, entryId: string): Promise<ContentResult<{ status: "archived" }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    const n = await db.asUser(userId, async (tx) => {
      const u = await tx.query(
        `update public.content_entries set status = 'archived', archived_at = now(), scheduled_for = null where id = $1 and status <> 'archived'`,
        [entryId],
      );
      if (u.rowCount === 1) {
        await tx.query(`delete from public.publishing_schedules where entry_id = $1 and status = 'queued'`, [entryId]);
        await audit(tx, entryId, "content.archive");
      }
      return u.rowCount;
    });
    return n === 1 ? ok({ status: "archived" as const }) : fail("forbidden", "You cannot archive this entry");
  } catch (e) {
    return mapWriteError(e);
  }
}

export async function restoreEntry(db: Database, userId: string, entryId: string): Promise<ContentResult<{ status: "draft" }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    const n = await db.asUser(userId, async (tx) => {
      const u = await tx.query(`update public.content_entries set status = 'draft', archived_at = null where id = $1 and status = 'archived'`, [entryId]);
      if (u.rowCount === 1) await audit(tx, entryId, "content.restore");
      return u.rowCount;
    });
    return n === 1 ? ok({ status: "draft" as const }) : fail("forbidden", "You cannot restore this entry");
  } catch (e) {
    return mapWriteError(e);
  }
}

/** Permanently deletes an archived entry, with its revisions, versions and SEO data. Needs content.delete. */
export async function deleteEntry(db: Database, userId: string, entryId: string): Promise<ContentResult<{ deleted: true }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    return await db.asUser(userId, async (tx) => {
      const e = await tx.query<{ status: string; organization_id: string; site_id: string; title: string }>(
        `select status, organization_id, site_id, title from public.content_entries where id = $1`,
        [entryId],
      );
      const row = e.rows[0];
      if (!row) return fail("not_found", "Entry not found");
      if (row.status !== "archived") return fail("invalid_input", "Archive the entry before deleting it permanently");
      const d = await tx.query(`delete from public.content_entries where id = $1`, [entryId]);
      if (d.rowCount !== 1) return rollbackWith(tx, fail("forbidden", "You cannot delete this entry"));
      await tx.query(`select public.record_audit($1, $2, 'content.delete', 'content_entry', $3, $4::jsonb)`, [
        row.organization_id,
        row.site_id,
        entryId,
        JSON.stringify({ title: row.title }),
      ]);
      return ok({ deleted: true as const });
    });
  } catch (e) {
    if (e instanceof RollbackSignal) return e.result as ContentResult<never>;
    return mapWriteError(e);
  }
}

export async function duplicateEntry(
  db: Database,
  userId: string,
  entryId: string,
  options: EntryOptions = {},
): Promise<ContentResult<{ id: string; slug: string; path: string }>> {
  const src = await getEntry(db, userId, entryId, options);
  if (!src.ok) return src;
  const e = src.value;
  const created = await createEntry(
    db,
    userId,
    {
      siteId: e.siteId,
      typeKey: e.typeKey,
      title: `${e.title} (copy)`.slice(0, 200),
      ...(e.summary ? { summary: e.summary } : {}),
      ...(e.type.hasBody ? { document: e.document } : {}),
      fields: e.fields,
    },
    options,
  );
  if (!created.ok) return created;
  const relations = Object.fromEntries(Object.entries(e.relations).map(([k, v]) => [k, v.map((x) => x.id)]));
  const saved = await saveEntry(
    db,
    userId,
    {
      entryId: created.value.id,
      title: `${e.title} (copy)`.slice(0, 200),
      relations,
      featuredMediaId: e.featuredMediaId,
      seo: { ...e.seo, canonicalUrl: null },
    },
    options,
  );
  if (!saved.ok) return saved;
  return created;
}

// ---------------------------------------------------------------------------- revisions and versions

export interface RevisionSummary {
  id: string;
  number: number;
  title: string;
  createdAt: string;
  author: string | null;
}

export async function listRevisions(
  db: Database,
  userId: string,
  entryId: string,
): Promise<
  ContentResult<{
    revisions: RevisionSummary[];
    versions: { id: string; number: number; title: string; path: string | null; publishedAt: string; publishedBy: string | null }[];
  }>
> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  return db.asUser(userId, async (tx) => {
    const visible = await tx.query(`select 1 from public.content_entries where id = $1`, [entryId]);
    if (visible.rowCount === 0) return fail("not_found", "Entry not found");
    const revs = await tx.query<{ id: string; revision_number: number; title: string; created_at: Date; author: string | null }>(
      `select r.id, r.revision_number, r.title, r.created_at, coalesce(p.display_name, p.email::text) as author
         from public.content_revisions r left join public.profiles p on p.id = r.created_by where r.entry_id = $1 order by r.revision_number desc limit 100`,
      [entryId],
    );
    const vers = await tx.query<{ id: string; version_number: number; title: string; path: string | null; published_at: Date; author: string | null }>(
      `select v.id, v.version_number, v.title, v.path, v.published_at, coalesce(p.display_name, p.email::text) as author
         from public.content_versions v left join public.profiles p on p.id = v.published_by where v.entry_id = $1 order by v.version_number desc limit 100`,
      [entryId],
    );
    return ok({
      revisions: revs.rows.map((r) => ({ id: r.id, number: r.revision_number, title: r.title, createdAt: r.created_at.toISOString(), author: r.author })),
      versions: vers.rows.map((v) => ({
        id: v.id,
        number: v.version_number,
        title: v.title,
        path: v.path,
        publishedAt: v.published_at.toISOString(),
        publishedBy: v.author,
      })),
    });
  });
}

export async function getRevision(
  db: Database,
  userId: string,
  entryId: string,
  revisionId: string,
  options: EntryOptions = {},
): Promise<ContentResult<{ id: string; number: number; title: string; summary: string | null; document: Document | null; createdAt: string }>> {
  if (!UUID_RE.test(entryId) || !UUID_RE.test(revisionId)) return fail("invalid_input", "invalid id");
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; revision_number: number; title: string; summary: string | null; document: unknown; created_at: Date }>(
      `select id, revision_number, title, summary, document, created_at from public.content_revisions where id = $1 and entry_id = $2`,
      [revisionId, entryId],
    ),
  );
  const row = r.rows[0];
  if (!row) return fail("not_found", "Revision not found");
  let document: Document | null = null;
  if (row.document) {
    const d = validateDocument(row.document, options);
    if (d.ok) document = d.value;
  }
  return ok({ id: row.id, number: row.revision_number, title: row.title, summary: row.summary, document, createdAt: row.created_at.toISOString() });
}

/** Makes a revision the working copy again. The current state is checkpointed first, so nothing is lost. */
export async function restoreRevision(
  db: Database,
  userId: string,
  entryId: string,
  revisionId: string,
  options: EntryOptions = {},
): Promise<ContentResult<{ updatedAt: string }>> {
  const rev = await getRevision(db, userId, entryId, revisionId, options);
  if (!rev.ok) return rev;
  try {
    return await db.asUser(userId, async (tx) => {
      const cur = await tx.query<{ site_id: string; organization_id: string; title: string; summary: string | null; fields: FieldValues; document: unknown }>(
        `select site_id, organization_id, title, summary, fields, document from public.content_entries where id = $1 for update`,
        [entryId],
      );
      const row = cur.rows[0];
      if (!row) return fail("not_found", "Entry not found");
      const fieldsRow = await tx.query<{ fields: FieldValues }>(`select fields from public.content_revisions where id = $1`, [revisionId]);
      await checkpointRevision(tx, entryId, row, row.title, row.summary, row.fields ?? {}, (row.document as Document | null) ?? null, userId, true);
      const u = await tx.query<{ updated_at: Date }>(
        `update public.content_entries set title = $2, summary = $3, document = $4::jsonb, fields = $5::jsonb, last_edited_by = $6 where id = $1 returning updated_at`,
        [
          entryId,
          rev.value.title,
          rev.value.summary,
          rev.value.document ? JSON.stringify(rev.value.document) : row.document === null ? null : JSON.stringify(row.document),
          JSON.stringify(fieldsRow.rows[0]?.fields ?? row.fields ?? {}),
          userId,
        ],
      );
      if (u.rowCount === 0) return rollbackWith(tx, fail("forbidden", "You cannot edit this entry"));
      await audit(tx, entryId, "content.revision_restored", { revision: rev.value.number });
      return ok({ updatedAt: u.rows[0]!.updated_at.toISOString() });
    });
  } catch (e) {
    if (e instanceof RollbackSignal) return e.result as ContentResult<never>;
    return mapWriteError(e);
  }
}

// ---------------------------------------------------------------------------- helpers

async function audit(tx: Transaction, entryId: string, action: string, metadata: Record<string, unknown> = {}): Promise<void> {
  await tx.query(
    `select public.record_audit(e.organization_id, e.site_id, $2, 'content_entry', e.id::text, $3::jsonb || jsonb_build_object('title', e.title))
       from public.content_entries e where e.id = $1`,
    [entryId, action, JSON.stringify(metadata)],
  );
}

/**
 * `SELECT ... FOR UPDATE` only returns rows the caller may update. When it returns nothing, tell apart
 * "no such entry (or not yours to know about)" from "you can see it but may not edit it".
 */
async function visibleButLocked(tx: Transaction, entryId: string): Promise<["forbidden" | "not_found", string]> {
  const visible = await tx.query(`select 1 from public.content_entries where id = $1`, [entryId]);
  return visible.rowCount > 0 ? ["forbidden", "You cannot edit this entry"] : ["not_found", "Entry not found"];
}

export function mapWriteError(e: unknown): { ok: false; error: ContentError } {
  switch (pgCode(e)) {
    case "42501":
      return fail("forbidden", "You do not have permission to do that");
    case "23505":
      return fail("slug_taken", "Another entry already uses this address");
    case "55000":
      return fail("media_not_ready", "An image or file in this entry is still processing or was rejected. Remove it or wait until it is ready.");
    case "23503":
      return fail("invalid_input", "A referenced media item or entry does not exist in this site");
    case "23514":
      return fail("invalid_input", "This change is not allowed");
    case "P0002":
      return fail("not_found", "Entry not found");
    default:
      throw e;
  }
}
