import { ok, type Database, type Transaction } from "@nexus-cms/core";
import { emptyDocument, extractAssetIds, validateDocument, type Document } from "@nexus-cms/editor";
import { z } from "zod";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";
import { slugify, SLUG_RE } from "./slug.ts";
import type { ArticleDetail, ArticleSummary, ContentError, SeoFields } from "./types.ts";

const CONTENT_TYPE = "post";
/** An autosave appends a revision only if the newest one is older than this. Publishing always checkpoints. */
const REVISION_INTERVAL_MS = 5 * 60 * 1000;

export async function listArticles(db: Database, userId: string, siteId: string): Promise<ContentResult<ArticleSummary[]>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  const rows = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; title: string; slug: string; status: string; updated_at: Date; published_at: Date | null }>(
      `select e.id, e.title, e.slug, e.status, e.updated_at, e.published_at
         from public.content_entries e join public.content_types ct on ct.id = e.content_type_id
        where e.site_id = $1 and ct.key = $2 and e.status <> 'archived'
        order by e.updated_at desc limit 200`,
      [siteId, CONTENT_TYPE],
    ),
  );
  return ok(rows.rows.map(toSummary));
}

export async function createArticle(db: Database, userId: string, input: { siteId: string; title: string }): Promise<ContentResult<{ id: string; slug: string }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  const title = input.title.trim();
  if (title.length < 1 || title.length > 200) return fail("invalid_input", "Title must be 1-200 characters");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const created = await db.asUser(userId, async (tx) => {
        const type = await tx.query<{ id: string; organization_id: string }>(
          `select ct.id, s.organization_id from public.content_types ct join public.sites s on s.id = ct.site_id where ct.site_id = $1 and ct.key = $2`,
          [input.siteId, CONTENT_TYPE],
        );
        const t = type.rows[0];
        if (!t) return null; // site not visible to this user
        const base = slugify(title) || "untitled";
        const taken = await tx.query<{ slug: string }>(
          `select slug from public.content_entries where site_id = $1 and content_type_id = $2 and locale = 'en' and (slug = $3 or slug like $3 || '-%')`,
          [input.siteId, t.id, base],
        );
        const used = new Set(taken.rows.map((r) => r.slug));
        let slug = base;
        for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
        const r = await tx.query<{ id: string }>(
          `insert into public.content_entries (site_id, organization_id, content_type_id, slug, title, document, created_by, author_id)
           values ($1, $2, $3, $4, $5, $6::jsonb, $7, $7) returning id`,
          [input.siteId, t.organization_id, t.id, slug, title, JSON.stringify(emptyDocument()), userId],
        );
        return { id: r.rows[0]!.id, slug };
      });
      if (!created) return fail("forbidden", "You cannot create articles on this site");
      return ok(created);
    } catch (e) {
      if (pgCode(e) === "42501") return fail("forbidden", "You cannot create articles on this site");
      if (pgCode(e) === "23505") continue; // another request took the slug: recompute
      throw e;
    }
  }
  return fail("slug_taken", "Could not allocate a unique address for this article");
}

interface ArticleRow {
  id: string;
  site_id: string;
  organization_id: string;
  title: string;
  slug: string;
  status: string;
  document: unknown;
  featured_media_id: string | null;
  updated_at: Date;
  published_at: Date | null;
  org_slug: string;
  site_slug: string;
  unpublished_changes: boolean;
  seo_title: string | null;
  meta_description: string | null;
  canonical_url: string | null;
  robots_index: boolean | null;
  robots_follow: boolean | null;
  og_image_media_id: string | null;
  focus_keyword: string | null;
}

export async function getArticle(db: Database, userId: string, entryId: string): Promise<ContentResult<ArticleDetail>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  const res = await db.asUser(userId, (tx) =>
    tx.query<ArticleRow>(
      `select e.id, e.site_id, e.organization_id, e.title, e.slug, e.status, e.document, e.featured_media_id, e.updated_at, e.published_at,
              o.slug::text as org_slug, s.slug::text as site_slug,
              (e.status = 'published' and e.updated_at > coalesce((select v.published_at from public.content_versions v where v.id = e.published_version_id), 'infinity'::timestamptz)) as unpublished_changes,
              m.seo_title, m.meta_description, m.canonical_url, m.robots_index, m.robots_follow, m.og_image_media_id, m.focus_keyword
         from public.content_entries e
         join public.sites s on s.id = e.site_id
         join public.organizations o on o.id = e.organization_id
         left join public.seo_metadata m on m.entry_id = e.id
        where e.id = $1`,
      [entryId],
    ),
  );
  const r = res.rows[0];
  if (!r) return fail("not_found", "Article not found");
  const doc = validateDocument(r.document);
  if (!doc.ok) return fail("invalid_document", "The stored document is not valid for this version of NEXUS", doc.errors);
  return ok({
    ...toSummary(r),
    siteId: r.site_id,
    organizationId: r.organization_id,
    orgSlug: r.org_slug,
    siteSlug: r.site_slug,
    document: doc.value,
    featuredMediaId: r.featured_media_id,
    hasUnpublishedChanges: r.unpublished_changes,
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

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const seoSchema = z.object({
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
  ogImageMediaId: z.string().regex(/^[0-9a-f-]{36}$/i).nullable().optional(),
  focusKeyword: optionalText(100),
});
const saveSchema = z.object({
  entryId: z.string().regex(/^[0-9a-f-]{36}$/i),
  title: z.string().trim().min(1, "Title is required").max(200),
  slug: z.string().trim().min(1).max(80).regex(SLUG_RE, "Slug may contain lowercase letters, digits and single hyphens").optional(),
  document: z.unknown(),
  featuredMediaId: z.string().regex(/^[0-9a-f-]{36}$/i).nullable().optional(),
  seo: seoSchema.optional(),
  /** `updatedAt` last returned to this client. If the row moved since, the save is refused (lost-update protection). */
  baseUpdatedAt: z.string().optional(),
});
export type SaveDraftInput = z.input<typeof saveSchema>;

/**
 * Saves the working copy. Validates the document (the XSS boundary), refuses stale writes, keeps the SEO row
 * and the media-usage index in step with the content, and checkpoints a revision at most every few minutes.
 */
export async function saveDraft(db: Database, userId: string, raw: SaveDraftInput): Promise<ContentResult<{ updatedAt: string; slug: string }>> {
  const parsed = saveSchema.safeParse(raw);
  if (!parsed.success) return fail("invalid_input", parsed.error.issues[0]?.message ?? "Invalid input", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  const input = parsed.data;
  const doc = validateDocument(input.document);
  if (!doc.ok) return fail("invalid_document", "The document contains content that is not allowed", doc.errors);

  try {
    return await db.asUser(userId, async (tx): Promise<ContentResult<{ updatedAt: string; slug: string }>> => {
      const cur = await tx.query<{ site_id: string; organization_id: string; slug: string; fresh: boolean | null }>(
        `select site_id, organization_id, slug,
                case when $2::text is null then null else date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $2::timestamptz) end as fresh
           from public.content_entries where id = $1 for update`,
        [input.entryId, input.baseUpdatedAt ?? null],
      );
      const row = cur.rows[0];
      if (!row) return fail(...(await visibleButLocked(tx, input.entryId)));
      if (row.fresh === false) return fail("conflict", "This article was changed somewhere else. Reload to see the latest version.");

      const slug = input.slug ?? row.slug;
      const upd = await tx.query<{ updated_at: Date }>(
        `update public.content_entries set title = $2, slug = $3, document = $4::jsonb, featured_media_id = $5 where id = $1 returning updated_at`,
        [input.entryId, input.title, slug, JSON.stringify(doc.value), input.featuredMediaId ?? null],
      );
      if (upd.rowCount === 0) return fail("forbidden", "You cannot edit this article"); // visible but not editable: RLS filtered the UPDATE

      if (input.seo) await upsertSeo(tx, input.entryId, row, input.seo);
      await syncMediaUsage(tx, input.entryId, row, extractAssetIds(doc.value), input.featuredMediaId ?? null, input.seo?.ogImageMediaId ?? null);
      await checkpointRevision(tx, input.entryId, row, input.title, doc.value, userId, false);
      return ok({ updatedAt: upd.rows[0]!.updated_at.toISOString(), slug });
    });
  } catch (e) {
    return mapWriteError(e);
  }
}

type Scope = { site_id: string; organization_id: string };

async function upsertSeo(tx: Transaction, entryId: string, scope: Scope, seo: z.infer<typeof seoSchema>): Promise<void> {
  const blank = (v: string | null | undefined): string | null => (v === undefined || v === null || v.trim() === "" ? null : v.trim());
  await tx.query(
    `insert into public.seo_metadata (entry_id, site_id, organization_id, seo_title, meta_description, canonical_url, robots_index, robots_follow, og_image_media_id, focus_keyword)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (entry_id) do update set seo_title = excluded.seo_title, meta_description = excluded.meta_description, canonical_url = excluded.canonical_url,
       robots_index = excluded.robots_index, robots_follow = excluded.robots_follow, og_image_media_id = excluded.og_image_media_id, focus_keyword = excluded.focus_keyword`,
    [entryId, scope.site_id, scope.organization_id, blank(seo.seoTitle), blank(seo.metaDescription), blank(seo.canonicalUrl), seo.robotsIndex ?? true, seo.robotsFollow ?? true, seo.ogImageMediaId ?? null, blank(seo.focusKeyword)],
  );
}

/** Keeps media_usage equal to the set of assets this entry references: the body, the featured image, the social image. */
async function syncMediaUsage(tx: Transaction, entryId: string, scope: Scope, bodyAssets: string[], featured: string | null, og: string | null): Promise<void> {
  const wanted: Array<[string, string]> = [...bodyAssets.map((a): [string, string] => [a, "body"])];
  if (featured) wanted.push([featured, "featured"]);
  if (og) wanted.push([og, "og"]);
  await tx.query(
    `delete from public.media_usage where entry_id = $1 and not exists (
       select 1 from unnest($2::uuid[], $3::text[]) as w(asset, path) where w.asset = media_usage.asset_id and w.path = media_usage.field_path)`,
    [entryId, wanted.map((w) => w[0]), wanted.map((w) => w[1])],
  );
  for (const [asset, path] of wanted) {
    await tx.query(
      `insert into public.media_usage (asset_id, entry_id, site_id, organization_id, field_path) values ($1, $2, $3, $4, $5) on conflict (asset_id, entry_id, field_path) do nothing`,
      [asset, entryId, scope.site_id, scope.organization_id, path],
    );
  }
}

async function checkpointRevision(tx: Transaction, entryId: string, scope: Scope, title: string, doc: Document, userId: string, force: boolean): Promise<void> {
  const last = await tx.query<{ created_at: Date }>(`select created_at from public.content_revisions where entry_id = $1 order by revision_number desc limit 1`, [entryId]);
  const lastAt = last.rows[0]?.created_at;
  if (!force && lastAt && Date.now() - lastAt.getTime() < REVISION_INTERVAL_MS) return;
  await tx.query(
    `insert into public.content_revisions (entry_id, site_id, organization_id, revision_number, title, fields, document, created_by)
     values ($1, $2, $3, (select coalesce(max(revision_number), 0) + 1 from public.content_revisions where entry_id = $1), $4, '{}'::jsonb, $5::jsonb, $6)`,
    [entryId, scope.site_id, scope.organization_id, title, JSON.stringify(doc), userId],
  );
}

/** Publishes the working copy: validates it, checkpoints a revision, then freezes an immutable snapshot in the database. */
export async function publishArticle(db: Database, userId: string, entryId: string): Promise<ContentResult<{ versionId: string }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    return await db.asUser(userId, async (tx): Promise<ContentResult<{ versionId: string }>> => {
      const r = await tx.query<{ site_id: string; organization_id: string; title: string; slug: string; document: unknown }>(
        `select site_id, organization_id, title, slug, document from public.content_entries where id = $1 for update`,
        [entryId],
      );
      const e = r.rows[0];
      if (!e) return fail(...(await visibleButLocked(tx, entryId)));
      if (e.title.trim() === "" || e.slug === "") return fail("invalid_input", "An article needs a title and an address before it can be published");
      const doc = validateDocument(e.document);
      if (!doc.ok) return fail("invalid_document", "The document contains content that is not allowed", doc.errors);
      await checkpointRevision(tx, entryId, e, e.title, doc.value, userId, true);
      const v = await tx.query<{ id: string }>(`select public.publish_entry($1) as id`, [entryId]);
      return ok({ versionId: v.rows[0]!.id });
    });
  } catch (e) {
    return mapWriteError(e);
  }
}

/** Returns a published article to draft. The public site stops serving it immediately. Needs publish permission. */
export async function unpublishArticle(db: Database, userId: string, entryId: string): Promise<ContentResult<{ status: string }>> {
  if (!UUID_RE.test(entryId)) return fail("invalid_input", "entryId must be a uuid");
  try {
    const n = await db.asUser(userId, (tx) => tx.query(`update public.content_entries set status = 'draft' where id = $1 and status = 'published'`, [entryId]));
    return n.rowCount === 1 ? ok({ status: "draft" }) : fail("not_found", "Published article not found");
  } catch (e) {
    return mapWriteError(e);
  }
}

/**
 * `SELECT ... FOR UPDATE` only returns rows the caller may update. When it returns nothing, tell apart
 * "no such article (or not yours to know about)" from "you can see it but may not edit it".
 */
async function visibleButLocked(tx: Transaction, entryId: string): Promise<["forbidden" | "not_found", string]> {
  const visible = await tx.query(`select 1 from public.content_entries where id = $1`, [entryId]);
  return visible.rowCount > 0 ? ["forbidden", "You cannot edit this article"] : ["not_found", "Article not found"];
}

function mapWriteError(e: unknown): { ok: false; error: ContentError } {
  switch (pgCode(e)) {
    case "42501":
      return fail("forbidden", "You do not have permission to do that");
    case "23505":
      return fail("slug_taken", "Another article already uses this address");
    case "55000":
      return fail("media_not_ready", "An image in this article is still processing or was rejected. Remove it or wait until it is ready.");
    case "23503":
      return fail("invalid_input", "A referenced image does not exist in this site");
    case "P0002":
      return fail("not_found", "Article not found");
    default:
      throw e;
  }
}

function toSummary(r: { id: string; title: string; slug: string; status: string; updated_at: Date; published_at: Date | null }): ArticleSummary {
  return { id: r.id, title: r.title, slug: r.slug, status: r.status, updatedAt: r.updated_at.toISOString(), publishedAt: r.published_at ? r.published_at.toISOString() : null };
}

export type { SeoFields };

/** UI hint: whether this user may publish the entry. The database enforces the real rule at publish time. */
export async function canPublishArticle(db: Database, userId: string, entryId: string): Promise<boolean> {
  if (!UUID_RE.test(entryId)) return false;
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ allowed: boolean }>(
      `select (private.has_permission(e.organization_id, e.site_id, 'content.publish')
               or (e.created_by = private.current_user_id() and private.has_permission(e.organization_id, e.site_id, 'content.publish_own'))) as allowed
         from public.content_entries e where e.id = $1`,
      [entryId],
    ),
  );
  return r.rows[0]?.allowed === true;
}
