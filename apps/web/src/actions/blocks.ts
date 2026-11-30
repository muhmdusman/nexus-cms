"use server";

import { revalidatePath } from "next/cache";
import { deleteReusableBlock, saveReusableBlock } from "@nexus-cms/content";
import { entryOptions } from "@/server/blocks";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import { toResult, type ActionResult } from "./result";

/** Creates (no `id`) or updates a reusable block. Data is validated against the block registry. */
export async function saveReusableBlockAction(input: {
  siteId: string;
  id?: string;
  name: string;
  blockType: string;
  data: unknown;
}): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const r = await saveReusableBlock(
    container().db,
    user.id,
    {
      siteId: String(input.siteId),
      name: String(input.name ?? ""),
      blockType: String(input.blockType ?? ""),
      data: input.data,
      ...(input.id ? { id: String(input.id) } : {}),
    },
    entryOptions.validateBlock ? { validateBlock: entryOptions.validateBlock } : {},
  );
  if (r.ok) revalidatePath(`/dashboard/sites/${input.siteId}/blocks`, "layout");
  return toResult(r);
}

/** Refused by the service while any entry still uses the block. */
export async function deleteReusableBlockAction(input: { siteId: string; id: string }): Promise<ActionResult<{ deleted: true }>> {
  const user = await requireUser();
  const r = await deleteReusableBlock(container().db, user.id, { siteId: String(input.siteId), id: String(input.id) });
  if (r.ok) revalidatePath(`/dashboard/sites/${input.siteId}/blocks`, "layout");
  return toResult(r);
}
