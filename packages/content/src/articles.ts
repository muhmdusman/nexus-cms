/**
 * Compatibility API for blog posts. Every function delegates to the generic entry service in `entries.ts`
 * with the built-in `post` type; new code should call the entry functions directly.
 */
import { ok, type Database } from "@nexus-cms/core";
import { createEntry, getEntry, listEntries, publishEntry, saveEntry, unpublishEntry, type EntryOptions, type SaveEntryInput } from "./entries.ts";
import { UUID_RE, type ContentResult } from "./errors.ts";
import type { ArticleDetail, ArticleSummary, SeoFields } from "./types.ts";

export async function listArticles(db: Database, userId: string, siteId: string): Promise<ContentResult<ArticleSummary[]>> {
  const r = await listEntries(db, userId, { siteId, type: "post", pageSize: 100 });
  if (!r.ok) return r;
  return ok(r.value.items.map((i) => ({ id: i.id, title: i.title, slug: i.slug, status: i.status, updatedAt: i.updatedAt, publishedAt: i.publishedAt })));
}

export function createArticle(db: Database, userId: string, input: { siteId: string; title: string }): Promise<ContentResult<{ id: string; slug: string }>> {
  return createEntry(db, userId, { siteId: input.siteId, typeKey: "post", title: input.title });
}

export async function getArticle(db: Database, userId: string, entryId: string, options: EntryOptions = {}): Promise<ContentResult<ArticleDetail>> {
  const r = await getEntry(db, userId, entryId, options);
  return r;
}

export type SaveDraftInput = SaveEntryInput;

export async function saveDraft(
  db: Database,
  userId: string,
  input: SaveDraftInput,
  options: EntryOptions = {},
): Promise<ContentResult<{ updatedAt: string; slug: string }>> {
  return saveEntry(db, userId, input, options);
}

export async function publishArticle(db: Database, userId: string, entryId: string, options: EntryOptions = {}): Promise<ContentResult<{ versionId: string }>> {
  return publishEntry(db, userId, entryId, options);
}

export function unpublishArticle(db: Database, userId: string, entryId: string): Promise<ContentResult<{ status: string }>> {
  return unpublishEntry(db, userId, entryId);
}

/** UI hint: whether this user may publish the entry. The database enforces the real rule at publish time. */
export async function canPublishArticle(db: Database, userId: string, entryId: string): Promise<boolean> {
  if (!UUID_RE.test(entryId)) return false;
  const r = await db.asUser(userId, (tx) => tx.query<{ allowed: boolean }>(`select private.can_publish_entry($1) as allowed`, [entryId]));
  return r.rows[0]?.allowed === true;
}

export type { SeoFields };
