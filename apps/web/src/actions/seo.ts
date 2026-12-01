"use server";

import { revalidatePath } from "next/cache";
import { deleteRedirect, saveRedirect } from "@nexus-cms/content";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import { toResult, type ActionResult } from "./result";

/** Creates (no `id`) or updates a redirect. The service validates paths, type and loops. */
export async function saveRedirectAction(input: {
  siteId: string;
  id?: string;
  source: string;
  destination: string;
  type: string;
  isActive: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const r = await saveRedirect(container().db, user.id, {
    siteId: String(input.siteId),
    source: String(input.source ?? ""),
    destination: String(input.destination ?? ""),
    type: String(input.type ?? ""),
    isActive: input.isActive !== false,
    ...(input.id ? { id: String(input.id) } : {}),
  });
  if (r.ok) revalidatePath(`/dashboard/sites/${input.siteId}/seo`);
  return toResult(r);
}

export async function deleteRedirectAction(input: { siteId: string; id: string }): Promise<ActionResult<{ deleted: true }>> {
  const user = await requireUser();
  const r = await deleteRedirect(container().db, user.id, { siteId: String(input.siteId), id: String(input.id) });
  if (r.ok) revalidatePath(`/dashboard/sites/${input.siteId}/seo`);
  return toResult(r);
}
