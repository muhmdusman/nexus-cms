"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  archiveEntry,
  createEntry,
  createOrganization,
  createSite,
  deleteEntry,
  duplicateEntry,
  restoreEntry,
} from "@nexus-cms/content";
import { entryOptions } from "@/server/blocks";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import { formText, toResult } from "./result";
import type { FormState } from "./auth";

const text = (form: FormData, key: string): string => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");

/** Echoes typed values back so React 19's automatic form reset keeps them after an error. */
const echo = (form: FormData, ...keys: string[]): Record<string, string> => Object.fromEntries(keys.map((k) => [k, text(form, k)]));

export async function createOrganizationAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await createOrganization(container().db, user.id, { name: text(form, "name") });
  if (!r.ok) return { error: r.error.message, values: echo(form, "name") };
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard");
}

export async function createSiteAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await createSite(container().db, user.id, { organizationId: text(form, "organizationId"), name: text(form, "name") });
  if (!r.ok) return { error: r.error.message, values: echo(form, "name") };
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/sites/${r.value.id}`);
}

/** Quick draft: creates a blog post and opens it in the editor. */
export async function createArticleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const siteId = formText(form, "siteId");
  const r = await createEntry(container().db, user.id, { siteId, typeKey: "post", title: formText(form, "title") }, entryOptions);
  if (!r.ok) return { error: r.error.message, values: echo(form, "title") };
  revalidatePath(`/dashboard/sites/${siteId}`, "layout");
  redirect(`/dashboard/entries/${r.value.id}`);
}

/**
 * Creates an entry of any content type from a form (`siteId`, `typeKey`, `title`) and opens it in the editor.
 * Access is checked by the service (the type must exist in a site the user can write to).
 */
export async function createEntryFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const siteId = formText(form, "siteId");
  const r = await createEntry(container().db, user.id, { siteId, typeKey: formText(form, "typeKey"), title: formText(form, "title") }, entryOptions);
  if (!r.ok) return { error: r.error.message, values: echo(form, "title") };
  revalidatePath(`/dashboard/sites/${siteId}`, "layout");
  redirect(`/dashboard/entries/${r.value.id}`);
}

export async function duplicateEntryAction(entryId: string) {
  const user = await requireUser();
  const r = await duplicateEntry(container().db, user.id, entryId, entryOptions);
  if (r.ok) revalidatePath("/dashboard", "layout");
  return toResult(r);
}

export async function archiveEntryAction(entryId: string) {
  const user = await requireUser();
  const r = await archiveEntry(container().db, user.id, entryId);
  if (r.ok) revalidatePath("/dashboard", "layout");
  return toResult(r);
}

export async function restoreEntryAction(entryId: string) {
  const user = await requireUser();
  const r = await restoreEntry(container().db, user.id, entryId);
  if (r.ok) revalidatePath("/dashboard", "layout");
  return toResult(r);
}

export async function deleteEntryAction(entryId: string) {
  const user = await requireUser();
  const r = await deleteEntry(container().db, user.id, entryId);
  if (r.ok) revalidatePath("/dashboard", "layout");
  return toResult(r);
}
