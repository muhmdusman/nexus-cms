import { ok, type Database } from "@nexus-cms/core";
import { validateRedirect } from "@nexus-cms/seo";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";

export interface RedirectItem {
  id: string;
  sourcePath: string;
  destination: string;
  type: "301" | "302" | "307" | "308";
  hitCount: number;
  isActive: boolean;
  createdAt: string;
}

export async function listRedirects(
  db: Database,
  userId: string,
  input: { siteId: string; q?: string; page?: number; pageSize?: number },
): Promise<ContentResult<{ items: RedirectItem[]; total: number; pageCount: number; canManage: boolean }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  const pageSize = Math.min(Math.max(input.pageSize ?? 50, 1), 200);
  const page = Math.max(input.page ?? 1, 1);
  const q = input.q?.trim() ? `%${input.q.trim().replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
  return db.asUser(userId, async (tx) => {
    const can = await tx.query<{ ok: boolean }>(`select private.has_permission(organization_id, id, 'seo.manage') as ok from public.sites where id = $1`, [
      input.siteId,
    ]);
    if (!can.rows[0]) return fail("not_found", "Site not found");
    const r = await tx.query<{
      id: string;
      source_path: string;
      destination: string;
      type: RedirectItem["type"];
      hit_count: string;
      is_active: boolean;
      created_at: Date;
      total: string;
    }>(
      `select id, source_path, destination, type::text as type, hit_count, is_active, created_at, count(*) over () as total from public.redirects
        where site_id = $1 and ($2::text is null or source_path ilike $2 or destination ilike $2)
        order by created_at desc limit $3 offset $4`,
      [input.siteId, q, pageSize, (page - 1) * pageSize],
    );
    const total = Number(r.rows[0]?.total ?? 0);
    return ok({
      canManage: can.rows[0].ok,
      total,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
      items: r.rows.map((x) => ({
        id: x.id,
        sourcePath: x.source_path,
        destination: x.destination,
        type: x.type,
        hitCount: Number(x.hit_count),
        isActive: x.is_active,
        createdAt: x.created_at.toISOString(),
      })),
    });
  });
}

/** Creates or updates a redirect. Refuses redirects that would form a loop with existing ones. */
export async function saveRedirect(
  db: Database,
  userId: string,
  input: { siteId: string; id?: string; source: string; destination: string; type: string | number; isActive?: boolean },
): Promise<ContentResult<{ id: string }>> {
  if (!UUID_RE.test(input.siteId) || (input.id !== undefined && !UUID_RE.test(input.id))) return fail("invalid_input", "invalid id");
  const v = validateRedirect({ source: input.source, destination: input.destination, type: input.type });
  if (!v.ok) return fail("invalid_input", v.error);
  const { source, destination, type } = v.value;
  try {
    return await db.asUser(userId, async (tx) => {
      // Follow site-path destinations; if the chain comes back to the source, it is a loop.
      let next: string | null = destination.startsWith("/") ? destination : null;
      for (let hops = 0; next && hops < 10; hops++) {
        if (next === source) return fail("invalid_input", "This redirect would create a loop");
        const r: { rows: { destination: string }[] } = await tx.query(
          `select destination from public.redirects where site_id = $1 and source_path = $2 and is_active and ($3::uuid is null or id <> $3)`,
          [input.siteId, next, input.id ?? null],
        );
        const d: string | undefined = r.rows[0]?.destination;
        next = d && d.startsWith("/") ? d : null;
      }
      if (input.id) {
        const u = await tx.query<{ id: string }>(
          `update public.redirects set source_path = $3, destination = $4, type = $5::public.redirect_type, is_active = $6 where id = $1 and site_id = $2 returning id`,
          [input.id, input.siteId, source, destination, String(type), input.isActive ?? true],
        );
        return u.rows[0] ? ok({ id: u.rows[0].id }) : fail("forbidden", "You cannot manage redirects on this site");
      }
      const r = await tx.query<{ id: string }>(
        `insert into public.redirects (site_id, organization_id, source_path, destination, type, is_active, created_by)
         select $1, organization_id, $2, $3, $4::public.redirect_type, $5, $6 from public.sites where id = $1 returning id`,
        [input.siteId, source, destination, String(type), input.isActive ?? true, userId],
      );
      return r.rows[0] ? ok({ id: r.rows[0].id }) : fail("not_found", "Site not found");
    });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage redirects on this site");
    if (pgCode(e) === "23505") return fail("slug_taken", "A redirect from this path already exists");
    if (pgCode(e) === "23514") return fail("invalid_input", "Source and destination must be valid and different");
    throw e;
  }
}

export async function deleteRedirect(db: Database, userId: string, input: { siteId: string; id: string }): Promise<ContentResult<{ deleted: true }>> {
  if (!UUID_RE.test(input.siteId) || !UUID_RE.test(input.id)) return fail("invalid_input", "invalid id");
  try {
    const r = await db.asUser(userId, (tx) => tx.query(`delete from public.redirects where id = $1 and site_id = $2`, [input.id, input.siteId]));
    return r.rowCount === 1 ? ok({ deleted: true as const }) : fail("forbidden", "You cannot manage redirects on this site");
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage redirects on this site");
    throw e;
  }
}
