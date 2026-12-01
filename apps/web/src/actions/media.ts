"use server";

import { emitEvent } from "@nexus-cms/content";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { deleteMedia, getMediaDetail, listMedia, updateMedia, type MediaListItem } from "@nexus-cms/media";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import type { ActionResult } from "./result";

/** A media item as the picker and uploader see it (no storage keys). */
export interface PickerMedia {
  id: string;
  kind: MediaListItem["kind"];
  status: string;
  filename: string;
  title: string | null;
  altText: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  /** Variant name usable with dashboardMediaUrl for a thumbnail, or null (documents). */
  thumbnail: string | null;
}

type Svc<T> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } };
const toAction = <T>(r: Svc<T>): ActionResult<T> => (r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code, message: r.error.message });
const invalid = (message: string): ActionResult<never> => ({ ok: false, code: "invalid_input", message });

const toPicker = (m: MediaListItem): PickerMedia => ({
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
  thumbnail: m.thumbnail,
});

const uuid = z.uuid();
const listInput = z.object({
  siteId: uuid,
  kind: z.enum(["image", "video", "document"]).optional(),
  q: z.string().max(200).optional(),
  page: z.number().int().min(1).max(10_000).optional(),
});

/** Ready media of a site for the picker dialog. Access is decided by the database for the signed-in user. */
export async function listPickerMediaAction(
  input: z.input<typeof listInput>,
): Promise<ActionResult<{ items: PickerMedia[]; page: number; pageCount: number; total: number }>> {
  const user = await requireUser();
  const parsed = listInput.safeParse(input);
  if (!parsed.success) return invalid("Invalid media query");
  const r = await listMedia(container().db, user.id, {
    siteId: parsed.data.siteId,
    kind: parsed.data.kind,
    q: parsed.data.q,
    status: "ready",
    page: parsed.data.page,
    pageSize: 24,
  });
  if (!r.ok) return toAction(r);
  return { ok: true, value: { items: r.value.items.map(toPicker), page: r.value.page, pageCount: r.value.pageCount, total: r.value.total } };
}

/** One media item of a site (used to show the current selection). Items of other sites are reported as not found. */
export async function getPickerMediaAction(input: { siteId: string; assetId: string }): Promise<ActionResult<PickerMedia>> {
  const user = await requireUser();
  if (!uuid.safeParse(input.siteId).success || !uuid.safeParse(input.assetId).success) return invalid("Invalid media id");
  const r = await getMediaDetail(container().db, user.id, input.assetId);
  if (!r.ok) return toAction(r);
  if (r.value.siteId !== input.siteId) return { ok: false, code: "not_found", message: "Media not found" };
  return { ok: true, value: toPicker(r.value) };
}

const updateInput = z.object({ siteId: uuid, assetId: uuid, title: z.string().max(200).nullable(), altText: z.string().max(300).nullable() });

export async function updateMediaAction(input: z.input<typeof updateInput>): Promise<ActionResult<{ updated: true }>> {
  const user = await requireUser();
  const parsed = updateInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? "Check the form and try again");
  const r = await updateMedia(container().db, user.id, { assetId: parsed.data.assetId, title: parsed.data.title, altText: parsed.data.altText });
  if (r.ok) {
    revalidatePath(`/dashboard/sites/${parsed.data.siteId}/media`);
    revalidatePath(`/dashboard/sites/${parsed.data.siteId}/media/${parsed.data.assetId}`);
  }
  return toAction(r);
}

/** Deletes an asset. The service refuses while published content or site settings use it and explains why. */
export async function deleteMediaAction(input: { siteId: string; assetId: string }): Promise<ActionResult<{ deleted: true }>> {
  const user = await requireUser();
  if (!uuid.safeParse(input.siteId).success || !uuid.safeParse(input.assetId).success) return invalid("Invalid media id");
  const c = container();
  const detail = await getMediaDetail(c.db, user.id, input.assetId);
  if (!detail.ok) return toAction(detail);
  if (detail.value.siteId !== input.siteId) return { ok: false, code: "not_found", message: "Media not found" };
  const r = await deleteMedia({ db: c.db, processed: c.processed, quarantine: c.quarantine }, user.id, input.assetId);
  if (!r.ok) return toAction(r);
  try {
    await emitEvent(
      { db: c.db, queue: c.queue },
      { siteId: input.siteId, event: "media.deleted", data: { assetId: input.assetId, filename: detail.value.filename } },
    );
  } catch (e) {
    // The file is already gone; a webhook that cannot be queued must not turn that into an error.
    console.error("media.deleted webhook could not be queued", e instanceof Error ? e.message : e);
  }
  revalidatePath(`/dashboard/sites/${input.siteId}/media`);
  return { ok: true, value: { deleted: true } };
}
