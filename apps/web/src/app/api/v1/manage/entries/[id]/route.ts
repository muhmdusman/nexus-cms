import { z } from "zod";
import { archiveEntry, deleteEntry, restoreEntry, saveEntry, seoInputSchema, type SaveEntryInput } from "@nexus-cms/content";
import { container } from "@/server/container";
import { entryOptions } from "@/server/blocks";
import { ApiProblem, json, parseWith, readJson, unwrap } from "@/server/api";
import { management } from "@/app/api/v1/_lib/server";
import { loadEntryForKey, serializeEntry } from "@/app/api/v1/_lib/manage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** One entry of the key's site with its working copy (content:read). */
export function GET(request: Request, ctx: Ctx): Promise<Response> {
  return management(request, "content:read", async (principal) => {
    const entry = await loadEntryForKey(principal, (await ctx.params).id);
    return json("management", { entry: serializeEntry(entry) });
  });
}

const patchSchema = z
  .object({
    title: z.string().min(1).max(200).optional(),
    slug: z.string().min(1).max(80).optional(),
    summary: z.string().max(1000).nullable().optional(),
    document: z.unknown().optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
    relations: z.record(z.string(), z.array(z.string())).optional(),
    featuredMediaId: z.string().nullable().optional(),
    seo: seoInputSchema.strict().optional(),
    baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

/**
 * Partial update of the working copy (content:write). Omitted properties stay unchanged; `fields` and `seo` are
 * merged shallowly into the current values; each key in `relations` replaces that relation. Send the entry's
 * `updatedAt` as `baseUpdatedAt` to refuse the write (409 conflict) if it changed since you read it. Without it,
 * the update is still applied atomically against the version read by this request.
 */
export function PATCH(request: Request, ctx: Ctx): Promise<Response> {
  return management(request, "content:write", async (principal) => {
    const id = (await ctx.params).id;
    const body = parseWith(patchSchema, await readJson(request), "Invalid update");
    const current = await loadEntryForKey(principal, id);
    const patch: SaveEntryInput = {
      entryId: current.id,
      title: body.title ?? current.title,
      baseUpdatedAt: body.baseUpdatedAt ?? current.updatedAt,
      ...(body.slug !== undefined ? { slug: body.slug } : {}),
      ...(body.summary !== undefined ? { summary: body.summary } : {}),
      ...(body.document !== undefined ? { document: body.document } : {}),
      ...(body.fields !== undefined ? { fields: { ...current.fields, ...body.fields } } : {}),
      ...(body.relations !== undefined ? { relations: body.relations } : {}),
      ...(body.featuredMediaId !== undefined ? { featuredMediaId: body.featuredMediaId } : {}),
      ...(body.seo !== undefined ? { seo: { ...current.seo, ...body.seo } } : {}),
    };
    unwrap(await saveEntry(container().db, principal.userId, patch, entryOptions));
    const entry = await loadEntryForKey(principal, current.id);
    return json("management", { entry: serializeEntry(entry) });
  });
}

/**
 * Permanently deletes an entry (content:write; the key's user also needs delete permission on the site).
 * Published or scheduled entries are refused with 409: unpublish them first. Drafts are archived and deleted;
 * if the delete is not allowed the draft is restored.
 */
export function DELETE(request: Request, ctx: Ctx): Promise<Response> {
  return management(request, "content:write", async (principal) => {
    const current = await loadEntryForKey(principal, (await ctx.params).id);
    if (current.status === "published" || current.status === "scheduled") {
      throw new ApiProblem("conflict", `The entry is ${current.status}. Unpublish it (or cancel the schedule) before deleting it.`);
    }
    const db = container().db;
    const wasArchived = current.status === "archived";
    if (!wasArchived) unwrap(await archiveEntry(db, principal.userId, current.id));
    const deleted = await deleteEntry(db, principal.userId, current.id);
    if (!deleted.ok) {
      if (!wasArchived) await restoreEntry(db, principal.userId, current.id);
      unwrap(deleted);
    }
    return json("management", { deleted: true, id: current.id });
  });
}
