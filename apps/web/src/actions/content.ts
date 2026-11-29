"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createArticle, createOrganization, createSite, publishArticle, saveDraft, unpublishArticle, type SaveDraftInput } from "@nexus-cms/content";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import type { FormState } from "./auth";

const text = (form: FormData, key: string): string => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");

export async function createOrganizationAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await createOrganization(container().db, user.id, { name: text(form, "name") });
  if (!r.ok) return { error: r.error.message };
  revalidatePath("/dashboard");
  redirect("/dashboard");
}

export async function createSiteAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await createSite(container().db, user.id, { organizationId: text(form, "organizationId"), name: text(form, "name") });
  if (!r.ok) return { error: r.error.message };
  redirect(`/dashboard/sites/${r.value.id}`);
}

export async function createArticleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await createArticle(container().db, user.id, { siteId: text(form, "siteId"), title: text(form, "title") });
  if (!r.ok) return { error: r.error.message };
  redirect(`/dashboard/articles/${r.value.id}`);
}

/** Plain, serializable result for client components (the editor autosaves through this). */
export type ActionResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string; details?: string[] };

export async function saveDraftAction(input: SaveDraftInput): Promise<ActionResult<{ updatedAt: string; slug: string }>> {
  const user = await requireUser();
  const r = await saveDraft(container().db, user.id, input);
  if (!r.ok && r.error.code === "invalid_document") {
    // Diagnostics: structure only (types of values), never document text.
    const shape = (v: unknown, depth = 0): unknown => (depth > 4 ? "…" : Array.isArray(v) ? v.slice(0, 4).map((x) => shape(x, depth + 1)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).slice(0, 8).map(([k, x]) => [k, shape(x, depth + 1)])) : typeof v === "string" ? `string(${v.length})` : typeof v);
    console.error("saveDraft: invalid document", JSON.stringify({ details: r.error.details, shape: shape(input.document) }));
  }
  return r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code, message: r.error.message, ...(r.error.details ? { details: r.error.details } : {}) };
}

export async function publishAction(entryId: string): Promise<ActionResult<{ versionId: string }>> {
  const user = await requireUser();
  const r = await publishArticle(container().db, user.id, entryId);
  return r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code, message: r.error.message, ...(r.error.details ? { details: r.error.details } : {}) };
}

export async function unpublishAction(entryId: string): Promise<ActionResult<{ status: string }>> {
  const user = await requireUser();
  const r = await unpublishArticle(container().db, user.id, entryId);
  return r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code, message: r.error.message };
}
