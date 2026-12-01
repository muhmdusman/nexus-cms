"use server";

import { revalidatePath } from "next/cache";
import { createContentType, deleteContentType, updateContentType } from "@nexus-cms/content";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import { toResult, type ActionResult } from "./result";

export interface ContentTypeInput {
  siteId: string;
  key: string;
  name: string;
  description?: string;
  urlPrefix: string;
  hasBody: boolean;
  /** Field definitions; validated by the service (fieldDefinitionsSchema). */
  fields: unknown;
}

const s = (v: unknown): string => (typeof v === "string" ? v : "");

export async function createContentTypeAction(input: ContentTypeInput): Promise<ActionResult<{ id: string; key: string }>> {
  const user = await requireUser();
  const r = await createContentType(container().db, user.id, {
    siteId: s(input.siteId),
    key: s(input.key),
    name: s(input.name),
    urlPrefix: s(input.urlPrefix),
    hasBody: input.hasBody === true,
    fields: input.fields,
    ...(s(input.description) ? { description: s(input.description) } : {}),
  });
  if (r.ok) revalidatePath(`/dashboard/sites/${input.siteId}`, "layout");
  return toResult(r);
}

/** Built-in types keep their key, URL prefix and body setting; the service ignores changes to those. */
export async function updateContentTypeAction(input: ContentTypeInput): Promise<ActionResult<{ key: string }>> {
  const user = await requireUser();
  const r = await updateContentType(container().db, user.id, {
    siteId: s(input.siteId),
    key: s(input.key),
    name: s(input.name),
    urlPrefix: s(input.urlPrefix),
    hasBody: input.hasBody === true,
    fields: input.fields,
    ...(s(input.description) ? { description: s(input.description) } : {}),
  });
  if (r.ok) revalidatePath(`/dashboard/sites/${input.siteId}`, "layout");
  return toResult(r);
}

export async function deleteContentTypeAction(input: { siteId: string; key: string }): Promise<ActionResult<{ deleted: true }>> {
  const user = await requireUser();
  const r = await deleteContentType(container().db, user.id, s(input.siteId), s(input.key));
  if (r.ok) revalidatePath(`/dashboard/sites/${input.siteId}`, "layout");
  return toResult(r);
}
