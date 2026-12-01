"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { deleteSite, getSite, updateSite, type SiteSettings } from "@nexus-cms/content";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import { toResult, type ActionResult } from "./result";

const patchInput = z.object({
  siteId: z.string().max(64),
  name: z.string().max(200).optional(),
  settings: z.record(z.string(), z.unknown()).default({}),
  sitemapTypes: z.array(z.string().max(64)).max(100).optional(),
});

export type SiteSettingsPatch = Omit<Partial<SiteSettings>, "seo"> & { seo?: Partial<SiteSettings["seo"]> };

/**
 * Applies a partial change to the site's settings: the current settings are loaded, the patch is merged on top
 * and the service validates the whole object again (Zod, theme overrides, robots sanitizing, media ownership).
 */
export async function updateSiteSettingsAction(input: {
  siteId: string;
  name?: string;
  settings?: SiteSettingsPatch;
  sitemapTypes?: string[];
}): Promise<ActionResult<{ settings: SiteSettings }>> {
  const user = await requireUser();
  const parsed = patchInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { siteId, name, settings: patch, sitemapTypes } = parsed.data;
  const db = container().db;
  const current = await getSite(db, user.id, siteId);
  if (!current.ok) return toResult(current);
  const seoPatch = patch["seo"] && typeof patch["seo"] === "object" && !Array.isArray(patch["seo"]) ? (patch["seo"] as Record<string, unknown>) : {};
  const merged = { ...current.value.settings, ...patch, seo: { ...current.value.settings.seo, ...seoPatch } };
  const r = await updateSite(db, user.id, {
    siteId,
    settings: merged,
    ...(name !== undefined ? { name } : {}),
    ...(sitemapTypes !== undefined ? { sitemapTypes } : {}),
  });
  if (r.ok) revalidatePath(`/dashboard/sites/${siteId}`, "layout");
  return toResult(r);
}

/**
 * Deletes the site (org admins only; the slug must be typed to confirm), then removes its stored files.
 * The keys are collected by the service before the rows disappear. File cleanup is best effort: a failure is
 * logged and never resurrects the site.
 */
export async function deleteSiteAction(input: { siteId: string; confirmSlug: string }): Promise<ActionResult<never>> {
  const user = await requireUser();
  const c = container();
  const r = await deleteSite(c.db, user.id, { siteId: String(input.siteId), confirmSlug: String(input.confirmSlug ?? "") });
  if (!r.ok) return toResult(r);
  const { processed, quarantine } = r.value.storageKeys;
  const results = await Promise.allSettled([...processed.map((k) => c.processed.delete(k)), ...quarantine.map((k) => c.quarantine.delete(k))]);
  const failed = results.filter((x) => x.status === "rejected").length;
  if (failed > 0) console.error(`deleteSite: ${failed} of ${results.length} stored objects could not be deleted`, { siteId: input.siteId });
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard");
}
