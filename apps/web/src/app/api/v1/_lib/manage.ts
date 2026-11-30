import "server-only";
import { getEntry, type ApiPrincipal, type ContentTypeInfo, type EntryDetail, type EntryListItem } from "@nexus-cms/content";
import type { MediaListItem } from "@nexus-cms/media";
import { container } from "@/server/container";
import { entryOptions } from "@/server/blocks";
import { ApiProblem, requireUuid, unwrap } from "@/server/api";

export const serializeListItem = (e: EntryListItem) => ({
  id: e.id,
  typeKey: e.typeKey,
  typeName: e.typeName,
  title: e.title,
  slug: e.slug,
  path: e.path,
  status: e.status,
  reviewStatus: e.reviewStatus,
  updatedAt: e.updatedAt,
  publishedAt: e.publishedAt,
  scheduledFor: e.scheduledFor,
  author: e.author,
  hasUnpublishedChanges: e.hasUnpublishedChanges,
});

export const serializeEntry = (e: EntryDetail) => ({
  ...serializeListItem(e),
  siteId: e.siteId,
  orgSlug: e.orgSlug,
  siteSlug: e.siteSlug,
  summary: e.summary,
  document: e.type.hasBody ? e.document : null,
  fields: e.fields,
  relations: Object.fromEntries(
    Object.entries(e.relations).map(([k, v]) => [k, v.map((r) => ({ id: r.id, title: r.title, typeKey: r.typeKey, status: r.status }))]),
  ),
  featuredMediaId: e.featuredMediaId,
  seo: e.seo,
  reviewNote: e.reviewNote,
  unpublishAt: e.unpublishAt,
  versionCount: e.versionCount,
  canEdit: e.canEdit,
  canPublish: e.canPublish,
});

export type ApiEntry = ReturnType<typeof serializeEntry>;

export const serializeType = (t: ContentTypeInfo) => ({
  id: t.id,
  key: t.key,
  name: t.name,
  description: t.description,
  urlPrefix: t.urlPrefix,
  hasBody: t.hasBody,
  isBuiltin: t.isBuiltin,
  sortOrder: t.sortOrder,
  fields: t.fields,
  entryCount: t.entryCount,
});

export const serializeMediaItem = (m: MediaListItem) => ({
  id: m.id,
  kind: m.kind,
  status: m.status,
  filename: m.filename,
  title: m.title,
  altText: m.altText,
  mimeType: m.mimeType,
  sizeBytes: m.sizeBytes,
  width: m.width,
  height: m.height,
  durationSeconds: m.durationSeconds,
  rejectionReason: m.rejectionReason,
  isPublic: m.isPublic,
  createdAt: m.createdAt,
});

/**
 * Loads an entry as the key's user and checks it belongs to the key's site. Entries of other sites answer 404
 * exactly like missing ones, so a key never learns about content outside its site.
 */
export async function loadEntryForKey(principal: ApiPrincipal, rawId: string): Promise<EntryDetail> {
  const id = requireUuid(rawId, "entry");
  const r = await getEntry(container().db, principal.userId, id, entryOptions);
  if (!r.ok && r.error.code === "not_found") throw new ApiProblem("not_found", "Entry not found");
  const e = unwrap(r);
  if (e.siteId !== principal.siteId) throw new ApiProblem("not_found", "Entry not found");
  return e;
}
