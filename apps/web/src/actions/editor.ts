"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  archiveEntry,
  cancelSchedule,
  deleteEntry,
  duplicateEntry,
  emitEvent,
  getEntry,
  getMediaForUser,
  listReusableBlocks,
  publishEntry,
  requestChanges,
  requestReview,
  restoreEntry,
  restoreRevision,
  saveEntry,
  scheduleUnpublish,
  schedulePublish,
  searchEntries,
  unpublishEntry,
  type ContentResult,
  type EntryDetail,
  type RelatedEntry,
  type ReusableBlock,
  type SaveEntryInput,
  type WebhookEvent,
} from "@nexus-cms/content";
import { entryOptions } from "@/server/blocks";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import { toResult, type ActionResult } from "./result";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPE_KEY_RE = /^[a-z][a-z0-9_]{1,62}$/;
const invalid = (message: string): ActionResult<never> => ({ ok: false, code: "invalid_input", message });
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** Workflow fields of an entry, re-read after every workflow action (each one moves `updatedAt`). */
export interface WorkflowState {
  status: EntryDetail["status"];
  reviewStatus: EntryDetail["reviewStatus"];
  reviewNote: string | null;
  updatedAt: string;
  publishedAt: string | null;
  scheduledFor: string | null;
  unpublishAt: string | null;
  hasUnpublishedChanges: boolean;
  slug: string;
  path: string;
  versionCount: number;
}

export type WorkflowResult<T> = ActionResult<{ result: T; state: WorkflowState | null }>;

async function readState(userId: string, entryId: string): Promise<{ state: WorkflowState; siteId: string } | null> {
  const r = await getEntry(container().db, userId, entryId, entryOptions);
  if (!r.ok) return null;
  const e = r.value;
  return {
    siteId: e.siteId,
    state: {
      status: e.status,
      reviewStatus: e.reviewStatus,
      reviewNote: e.reviewNote,
      updatedAt: e.updatedAt,
      publishedAt: e.publishedAt,
      scheduledFor: e.scheduledFor,
      unpublishAt: e.unpublishAt,
      hasUnpublishedChanges: e.hasUnpublishedChanges,
      slug: e.slug,
      path: e.path,
      versionCount: e.versionCount,
    },
  };
}

function revalidateEntry(entryId: string, siteId: string | null, publicPages: boolean): void {
  revalidatePath(`/dashboard/entries/${entryId}`, "layout");
  revalidatePath(`/preview/${entryId}`);
  if (siteId) revalidatePath(`/dashboard/sites/${siteId}`, "layout");
  if (publicPages) revalidatePath("/s/[org]/[site]", "layout");
}

/** Webhooks are best effort: a failure to queue them must not turn a successful publish into an error. */
async function emit(siteId: string, event: WebhookEvent, data: Record<string, unknown>): Promise<void> {
  try {
    const c = container();
    await emitEvent({ db: c.db, queue: c.queue }, { siteId, event, data });
  } catch (e) {
    console.error(`webhook event ${event} could not be queued`, e instanceof Error ? e.message : e);
  }
}

/**
 * Runs a workflow service, then returns its result together with the entry's fresh workflow state, revalidates
 * the affected pages and emits the webhook event (the content services do not emit events themselves; the worker
 * does it only for scheduled runs).
 */
async function workflow<T>(
  entryId: unknown,
  run: (userId: string, entryId: string) => Promise<ContentResult<T>>,
  opts: { event?: (r: T, state: WorkflowState) => [WebhookEvent, Record<string, unknown>]; publicPages?: boolean } = {},
): Promise<WorkflowResult<T>> {
  const user = await requireUser();
  const id = text(entryId);
  if (!UUID_RE.test(id)) return invalid("entryId must be a uuid");
  const r = await run(user.id, id);
  if (!r.ok) return toResult(r);
  const fresh = await readState(user.id, id);
  revalidateEntry(id, fresh?.siteId ?? null, opts.publicPages === true);
  if (opts.event && fresh) {
    const [event, data] = opts.event(r.value, fresh.state);
    await emit(fresh.siteId, event, data);
  }
  return { ok: true, value: { result: r.value, state: fresh?.state ?? null } };
}

// ---------------------------------------------------------------------------- saving

/** Autosave. `siteId` is only used to revalidate the content list; the entry itself is authorized by the service. */
export async function saveEntryAction(input: SaveEntryInput, siteId: string): Promise<ActionResult<{ updatedAt: string; slug: string; path: string }>> {
  const user = await requireUser();
  if (!input || typeof input !== "object") return invalid("Invalid input");
  const r = await saveEntry(container().db, user.id, input, entryOptions);
  if (r.ok && typeof siteId === "string" && UUID_RE.test(siteId)) revalidatePath(`/dashboard/sites/${siteId}/content`);
  return toResult(r);
}

// ---------------------------------------------------------------------------- publishing workflow

export async function publishEntryAction(entryId: string): Promise<WorkflowResult<{ versionId: string; path: string }>> {
  return workflow(entryId, (u, id) => publishEntry(container().db, u, id, entryOptions), {
    publicPages: true,
    event: (r) => ["entry.published", { entryId, versionId: r.versionId, path: r.path }],
  });
}

export async function unpublishEntryAction(entryId: string): Promise<WorkflowResult<{ status: "draft" }>> {
  return workflow(entryId, (u, id) => unpublishEntry(container().db, u, id), {
    publicPages: true,
    event: (_r, s) => ["entry.unpublished", { entryId, path: s.path }],
  });
}

export async function requestReviewAction(entryId: string, note: string): Promise<WorkflowResult<{ reviewStatus: "pending" }>> {
  const n = text(note);
  if (n.length > 2000) return invalid("The note can be at most 2000 characters");
  return workflow(entryId, (u, id) => requestReview(container().db, u, id, n));
}

export async function requestChangesAction(entryId: string, note: string): Promise<WorkflowResult<{ reviewStatus: "changes_requested" }>> {
  const n = text(note);
  if (!n.trim()) return invalid("Explain what should change");
  if (n.length > 2000) return invalid("The note can be at most 2000 characters");
  return workflow(entryId, (u, id) => requestChanges(container().db, u, id, n));
}

function parseInstant(iso: unknown): Date | null {
  const s = text(iso);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function schedulePublishAction(entryId: string, at: string): Promise<WorkflowResult<{ runAt: string }>> {
  const when = parseInstant(at);
  if (!when) return invalid("Choose a valid date and time");
  return workflow(entryId, (u, id) => schedulePublish(container().db, u, id, when));
}

export async function scheduleUnpublishAction(entryId: string, at: string): Promise<WorkflowResult<{ runAt: string }>> {
  const when = parseInstant(at);
  if (!when) return invalid("Choose a valid date and time");
  return workflow(entryId, (u, id) => scheduleUnpublish(container().db, u, id, when));
}

export async function cancelScheduleAction(entryId: string, action: "publish" | "unpublish"): Promise<WorkflowResult<{ cancelled: true }>> {
  if (action !== "publish" && action !== "unpublish") return invalid("Unknown schedule");
  return workflow(entryId, (u, id) => cancelSchedule(container().db, u, id, action));
}

export async function archiveEntryAction(entryId: string): Promise<WorkflowResult<{ status: "archived" }>> {
  return workflow(entryId, (u, id) => archiveEntry(container().db, u, id), {
    publicPages: true,
    event: (_r, s) => ["entry.archived", { entryId, path: s.path }],
  });
}

export async function restoreEntryAction(entryId: string): Promise<WorkflowResult<{ status: "draft" }>> {
  return workflow(entryId, (u, id) => restoreEntry(container().db, u, id));
}

export async function duplicateEntryAction(entryId: string): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const id = text(entryId);
  if (!UUID_RE.test(id)) return invalid("entryId must be a uuid");
  const r = await duplicateEntry(container().db, user.id, id, entryOptions);
  if (!r.ok) return toResult(r);
  revalidatePath("/dashboard/sites/[siteId]", "layout");
  return { ok: true, value: { id: r.value.id } };
}

/**
 * Permanently deletes an archived entry, then redirects to the content list of its type. (Redirecting instead of
 * revalidating the editor page avoids re-rendering a page whose entry no longer exists.)
 */
export async function deleteEntryAction(entryId: string): Promise<ActionResult<never>> {
  const user = await requireUser();
  const id = text(entryId);
  if (!UUID_RE.test(id)) return invalid("entryId must be a uuid");
  const db = container().db;
  const before = await getEntry(db, user.id, id, entryOptions);
  if (!before.ok) return toResult(before);
  const r = await deleteEntry(db, user.id, id);
  if (!r.ok) return toResult(r);
  const { siteId, typeKey } = before.value;
  revalidatePath(`/dashboard/sites/${siteId}`, "layout");
  redirect(`/dashboard/sites/${siteId}/content?type=${encodeURIComponent(typeKey)}`);
}

export async function restoreRevisionAction(entryId: string, revisionId: string): Promise<ActionResult<{ updatedAt: string }>> {
  const user = await requireUser();
  const id = text(entryId);
  const rev = text(revisionId);
  if (!UUID_RE.test(id) || !UUID_RE.test(rev)) return invalid("invalid id");
  const r = await restoreRevision(container().db, user.id, id, rev, entryOptions);
  if (r.ok) revalidateEntry(id, null, false);
  return toResult(r);
}

// ---------------------------------------------------------------------------- pickers

/** Reference pickers: entries of `typeKey` in the site (RLS decides what the user can see). */
export async function searchEntriesAction(siteId: string, typeKey: string, q: string): Promise<ActionResult<RelatedEntry[]>> {
  const user = await requireUser();
  if (!UUID_RE.test(text(siteId)) || !TYPE_KEY_RE.test(text(typeKey))) return invalid("Invalid search");
  const items = await searchEntries(container().db, user.id, { siteId, typeKey, q: text(q).slice(0, 100), limit: 20 });
  return { ok: true, value: items };
}

export async function listReusableBlocksAction(siteId: string): Promise<ActionResult<ReusableBlock[]>> {
  const user = await requireUser();
  return toResult(await listReusableBlocks(container().db, user.id, text(siteId)));
}

export interface MediaBrief {
  kind: string;
  filename: string;
  alt: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
}

/** Names and kinds of ready media of a site, for node views and default alt text. */
export async function mediaInfoAction(siteId: string, ids: string[]): Promise<ActionResult<Record<string, MediaBrief>>> {
  const user = await requireUser();
  if (!UUID_RE.test(text(siteId)) || !Array.isArray(ids)) return invalid("Invalid request");
  const wanted = ids.filter((i): i is string => typeof i === "string" && UUID_RE.test(i)).slice(0, 100);
  const media = await getMediaForUser(container().db, user.id, siteId, wanted);
  const out: Record<string, MediaBrief> = {};
  for (const [id, m] of media) out[id] = { kind: m.kind, filename: m.filename, alt: m.alt, mimeType: m.mimeType, sizeBytes: m.sizeBytes };
  return { ok: true, value: out };
}
