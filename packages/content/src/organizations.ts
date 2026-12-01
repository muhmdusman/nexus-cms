import { ok, type Database } from "@nexus-cms/core";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";
import { slugify } from "./slug.ts";
import type { OrganizationSummary, SiteSummary } from "./types.ts";

const ORG_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,62})[a-z0-9]$/;
const SITE_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62})[a-z0-9]?$/;

/** Organizations the user belongs to, each with the sites they can see. Row Level Security does the filtering. */
export function listMyOrganizations(db: Database, userId: string): Promise<OrganizationSummary[]> {
  return db.asUser(userId, async (tx) => {
    const orgs = await tx.query<{ id: string; name: string; slug: string }>(
      `select id, name, slug::text as slug from public.organizations order by created_at`,
    );
    const sites = await tx.query<{ id: string; organization_id: string; name: string; slug: string }>(
      `select id, organization_id, name, slug::text as slug from public.sites order by created_at`,
    );
    return orgs.rows.map((o) => ({
      ...o,
      sites: sites.rows
        .filter((s) => s.organization_id === o.id)
        .map((s): SiteSummary => ({ id: s.id, organizationId: s.organization_id, name: s.name, slug: s.slug })),
    }));
  });
}

export async function createOrganization(
  db: Database,
  userId: string,
  input: { name: string; slug?: string },
): Promise<ContentResult<{ id: string; slug: string }>> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > 120) return fail("invalid_input", "Organization name must be 1-120 characters");
  const explicit = input.slug !== undefined && input.slug !== "";
  const base = explicit ? input.slug!.toLowerCase() : slugify(name, 56) || "org";
  if (explicit && !ORG_SLUG_RE.test(base)) return fail("invalid_input", "Slug must be 3-64 characters: lowercase letters, digits and hyphens");
  const candidates = explicit ? [base] : [base, ...[2, 3, 4, 5].map((n) => `${base}-${n}`), `${base}-${Math.random().toString(36).slice(2, 7)}`];
  for (const slug of candidates) {
    if (!ORG_SLUG_RE.test(slug)) continue;
    try {
      const id = await db.asUser(
        userId,
        async (tx) => (await tx.query<{ id: string }>(`select public.create_organization($1, $2) as id`, [name, slug])).rows[0]!.id,
      );
      return ok({ id, slug });
    } catch (e) {
      if (pgCode(e) === "23505") continue;
      throw e;
    }
  }
  return fail("slug_taken", "That organization address is already taken");
}

export async function createSite(
  db: Database,
  userId: string,
  input: { organizationId: string; name: string; slug?: string },
): Promise<ContentResult<{ id: string; slug: string }>> {
  if (!UUID_RE.test(input.organizationId)) return fail("invalid_input", "organizationId must be a uuid");
  const name = input.name.trim();
  if (name.length < 1 || name.length > 120) return fail("invalid_input", "Site name must be 1-120 characters");
  const explicit = input.slug !== undefined && input.slug !== "";
  const base = explicit ? input.slug!.toLowerCase() : slugify(name, 56) || "site";
  if (explicit && !SITE_SLUG_RE.test(base)) return fail("invalid_input", "Slug may contain lowercase letters, digits and hyphens");
  const candidates = explicit ? [base] : [base, ...[2, 3, 4, 5].map((n) => `${base}-${n}`)];
  for (const slug of candidates) {
    if (!SITE_SLUG_RE.test(slug)) continue;
    try {
      const id = await db.asUser(
        userId,
        async (tx) => (await tx.query<{ id: string }>(`select public.create_site($1, $2, $3) as id`, [input.organizationId, name, slug])).rows[0]!.id,
      );
      return ok({ id, slug });
    } catch (e) {
      if (pgCode(e) === "42501") return fail("forbidden", "You cannot create sites in this organization");
      if (pgCode(e) === "23505") continue;
      throw e;
    }
  }
  return fail("slug_taken", "That site address is already used in this organization");
}
