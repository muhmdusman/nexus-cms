import { ok, type Database } from "@nexus-cms/core";
import { sanitizeRobotsExtra } from "@nexus-cms/seo";
import { validateOverrides, THEMES } from "@nexus-cms/themes";
import { z } from "zod";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";

const SAFE_HREF = (v: string) => /^(https?:\/\/[^\s]+|mailto:[^\s]+|\/(?!\/)[^\s]*)$/i.test(v);
const navLink = z.object({
  label: z.string().trim().min(1).max(60),
  href: z.string().trim().min(1).max(2048).refine(SAFE_HREF, "Links must be http(s), mailto: or start with /"),
});

export const siteSettingsSchema = z.object({
  description: z.string().trim().max(500).default(""),
  logoMediaId: z.string().regex(UUID_RE).nullable().default(null),
  themeKey: z
    .string()
    .refine((k) => THEMES.some((t) => t.key === k), "Unknown theme")
    .default("default"),
  themeOverrides: z.record(z.string(), z.unknown()).default({}),
  navigation: z.array(navLink).max(12).default([]),
  footerText: z.string().trim().max(500).default(""),
  footerLinks: z.array(navLink).max(20).default([]),
  homePageId: z.string().regex(UUID_RE).nullable().default(null),
  postsPerPage: z.number().int().min(1).max(50).default(10),
  seo: z
    .object({
      titleTemplate: z
        .string()
        .trim()
        .max(120)
        .refine((v) => v === "" || v.includes("%s"), "The title template must contain %s where the page title goes")
        .default("%s"),
      defaultDescription: z.string().trim().max(300).default(""),
      defaultOgImageId: z.string().regex(UUID_RE).nullable().default(null),
      noindexSite: z.boolean().default(false),
      robotsExtra: z.string().max(5000).default(""),
      organizationName: z.string().trim().max(120).default(""),
      sameAs: z.array(z.string().trim().url().max(2048)).max(10).default([]),
    })
    .default({ titleTemplate: "%s", defaultDescription: "", defaultOgImageId: null, noindexSite: false, robotsExtra: "", organizationName: "", sameAs: [] }),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

/** Parses stored settings leniently: invalid parts fall back to defaults so a bad value never breaks the site. */
export function parseSiteSettings(raw: unknown): SiteSettings {
  const r = siteSettingsSchema.safeParse(raw ?? {});
  if (r.success) return r.data;
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const shape = siteSettingsSchema.shape as Record<string, z.ZodType>;
    if (shape[k]?.safeParse(v).success) out[k] = v;
  }
  return siteSettingsSchema.parse(out);
}

export interface SiteDetail {
  id: string;
  organizationId: string;
  organizationSlug: string;
  name: string;
  slug: string;
  settings: SiteSettings;
  sitemapTypes: string[];
  canManage: boolean;
  canDelete: boolean;
}

export async function getSite(db: Database, userId: string, siteId: string): Promise<ContentResult<SiteDetail>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  const r = await db.asUser(userId, (tx) =>
    tx.query<{
      id: string;
      organization_id: string;
      org_slug: string;
      name: string;
      slug: string;
      settings: unknown;
      include_types: string[] | null;
      can_manage: boolean;
      can_delete: boolean;
    }>(
      `select s.id, s.organization_id, o.slug::text as org_slug, s.name, s.slug::text as slug, ss.settings, sm.include_types,
              private.has_permission(s.organization_id, s.id, 'site.manage') as can_manage,
              private.has_permission(s.organization_id, null, 'org.manage') as can_delete
         from public.sites s join public.organizations o on o.id = s.organization_id
         left join public.site_settings ss on ss.site_id = s.id left join public.sitemap_settings sm on sm.site_id = s.id
        where s.id = $1`,
      [siteId],
    ),
  );
  const row = r.rows[0];
  if (!row) return fail("not_found", "Site not found");
  return ok({
    id: row.id,
    organizationId: row.organization_id,
    organizationSlug: row.org_slug,
    name: row.name,
    slug: row.slug,
    settings: parseSiteSettings(row.settings),
    sitemapTypes: row.include_types ?? [],
    canManage: row.can_manage,
    canDelete: row.can_delete,
  });
}

/**
 * Updates site name and settings. Media referenced by settings (logo, default social image) must belong to the
 * site and becomes publicly deliverable, because the public site shows it.
 */
export async function updateSite(
  db: Database,
  userId: string,
  input: { siteId: string; name?: string; settings: unknown; sitemapTypes?: string[] },
): Promise<ContentResult<{ settings: SiteSettings }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  const parsed = siteSettingsSchema.safeParse(input.settings);
  if (!parsed.success)
    return fail(
      "invalid_input",
      parsed.error.issues[0]?.message ?? "Invalid settings",
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    );
  const settings = parsed.data;
  const overrides = validateOverrides(settings.themeOverrides);
  if (!overrides.ok) return fail("invalid_input", overrides.errors[0] ?? "Invalid theme overrides", overrides.errors);
  settings.themeOverrides = overrides.value as Record<string, unknown>;
  settings.seo.robotsExtra = sanitizeRobotsExtra(settings.seo.robotsExtra).text;
  const name = input.name?.trim();
  if (name !== undefined && (name.length < 1 || name.length > 120)) return fail("invalid_input", "Site name must be 1-120 characters");
  try {
    return await db.asUser(userId, async (tx) => {
      const can = await tx.query<{ ok: boolean }>(`select private.has_permission(organization_id, id, 'site.manage') as ok from public.sites where id = $1`, [
        input.siteId,
      ]);
      if (!can.rows[0]) return fail("not_found", "Site not found");
      if (!can.rows[0].ok) return fail("forbidden", "You cannot change this site's settings");
      const media = [settings.logoMediaId, settings.seo.defaultOgImageId].filter((x): x is string => !!x);
      if (media.length) {
        const found = await tx.query<{ id: string }>(`select id from public.media_assets where site_id = $1 and id = any($2::uuid[]) and status = 'READY'`, [
          input.siteId,
          media,
        ]);
        if (found.rowCount !== new Set(media).size)
          return fail(
            "invalid_input",
            "The logo or default social image is no longer available in this site's media library; choose another image or clear it",
          );
        await tx.query(`update public.media_assets set is_public = true where id = any($1::uuid[])`, [media]);
      }
      if (settings.homePageId) {
        const page = await tx.query(`select 1 from public.content_entries where id = $1 and site_id = $2`, [settings.homePageId, input.siteId]);
        if (page.rowCount === 0) return fail("invalid_input", "The home page must be an entry of this site");
      }
      if (name) await tx.query(`update public.sites set name = $2 where id = $1`, [input.siteId, name]);
      await tx.query(`update public.site_settings set settings = $2::jsonb, updated_at = now() where site_id = $1`, [input.siteId, JSON.stringify(settings)]);
      if (input.sitemapTypes) {
        const sm = await tx.query(`update public.sitemap_settings set include_types = $2::text[], updated_at = now() where site_id = $1`, [
          input.siteId,
          input.sitemapTypes.filter((t) => /^[a-z][a-z0-9_]{1,62}$/.test(t)),
        ]);
        // Row security on sitemap_settings requires seo.manage; zero rows means the caller lacks it. Roll back everything.
        if (sm.rowCount === 0) throw Object.assign(new Error("seo.manage required for sitemap settings"), { code: "42501" });
      }
      await tx.query(`select public.record_audit(organization_id, id, 'site.settings_update', 'site', id::text, '{}'::jsonb) from public.sites where id = $1`, [
        input.siteId,
      ]);
      return ok({ settings });
    });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot change this site's settings");
    throw e;
  }
}

/** Storage keys of every object belonging to the site (processed variants and pending uploads), for cleanup. */
export async function siteStorageKeys(db: Database, siteId: string): Promise<{ processed: string[]; quarantine: string[] }> {
  return db.asService(async (tx) => {
    const p = await tx.query<{ storage_key: string }>(`select storage_key from public.media_variants where site_id = $1`, [siteId]);
    const q = await tx.query<{ quarantine_key: string }>(`select quarantine_key from public.media_uploads where site_id = $1`, [siteId]);
    return { processed: p.rows.map((r) => r.storage_key), quarantine: q.rows.map((r) => r.quarantine_key) };
  });
}

/**
 * Deletes a site and everything in it. Requires org.manage and the exact site slug as confirmation. The caller
 * removes stored files using the keys returned (collected before the rows disappear).
 */
export async function deleteSite(
  db: Database,
  userId: string,
  input: { siteId: string; confirmSlug: string },
): Promise<ContentResult<{ storageKeys: { processed: string[]; quarantine: string[] } }>> {
  const site = await getSite(db, userId, input.siteId);
  if (!site.ok) return site;
  if (!site.value.canDelete) return fail("forbidden", "Only organization admins can delete websites");
  if (input.confirmSlug.trim().toLowerCase() !== site.value.slug) return fail("invalid_input", `Type "${site.value.slug}" to confirm`);
  const keys = await siteStorageKeys(db, input.siteId);
  try {
    const r = await db.asUser(userId, async (tx) => {
      await tx.query(`select public.record_audit($1, null, 'site.delete', 'site', $2, $3::jsonb)`, [
        site.value.organizationId,
        input.siteId,
        JSON.stringify({ name: site.value.name, slug: site.value.slug }),
      ]);
      // Live pointers reference versions; let the cascade remove both.
      return tx.query(`delete from public.sites where id = $1`, [input.siteId]);
    });
    return r.rowCount === 1 ? ok({ storageKeys: keys }) : fail("forbidden", "Only organization admins can delete websites");
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "Only organization admins can delete websites");
    throw e;
  }
}
