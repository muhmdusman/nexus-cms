import { ok, type Database } from "@nexus-cms/core";
import { fail, UUID_RE, type ContentResult } from "./errors.ts";

export interface ActivityItem {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  siteId: string | null;
  siteName: string | null;
  actor: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/** Audit log of an organization (optionally one site). Requires audit.read; others get an empty, flagged result. */
export async function listActivity(
  db: Database,
  userId: string,
  input: { organizationId: string; siteId?: string | undefined; action?: string | undefined; page?: number | undefined; pageSize?: number | undefined },
): Promise<ContentResult<{ items: ActivityItem[]; total: number; pageCount: number; canRead: boolean }>> {
  if (!UUID_RE.test(input.organizationId) || (input.siteId && !UUID_RE.test(input.siteId))) return fail("invalid_input", "invalid id");
  const pageSize = Math.min(Math.max(input.pageSize ?? 50, 1), 200);
  const page = Math.max(input.page ?? 1, 1);
  return db.asUser(userId, async (tx) => {
    const can = await tx.query<{ ok: boolean }>(`select private.has_permission($1, $2, 'audit.read') as ok`, [input.organizationId, input.siteId ?? null]);
    if (!can.rows[0]?.ok) return ok({ items: [], total: 0, pageCount: 1, canRead: false });
    const r = await tx.query<{
      id: string;
      action: string;
      resource_type: string;
      resource_id: string | null;
      site_id: string | null;
      site_name: string | null;
      actor: string | null;
      metadata: Record<string, unknown>;
      created_at: Date;
      total: string;
    }>(
      `select a.id::text, a.action, a.resource_type, a.resource_id, a.site_id, s.name as site_name, coalesce(p.display_name, p.email::text) as actor,
              a.metadata, a.created_at, count(*) over () as total
         from public.audit_logs a left join public.sites s on s.id = a.site_id left join public.profiles p on p.id = a.actor_id
        where a.organization_id = $1 and ($2::uuid is null or a.site_id = $2) and ($3::text is null or a.action like $3 || '%')
        order by a.created_at desc, a.id desc limit $4 offset $5`,
      [input.organizationId, input.siteId ?? null, input.action?.replace(/[^a-z_.]/g, "") || null, pageSize, (page - 1) * pageSize],
    );
    const total = Number(r.rows[0]?.total ?? 0);
    return ok({
      canRead: true,
      total,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
      items: r.rows.map((a) => ({
        id: a.id,
        action: a.action,
        resourceType: a.resource_type,
        resourceId: a.resource_id,
        siteId: a.site_id,
        siteName: a.site_name,
        actor: a.actor,
        metadata: a.metadata,
        createdAt: a.created_at.toISOString(),
      })),
    });
  });
}

export interface DashboardSummary {
  sites: number;
  entries: { drafts: number; published: number; scheduled: number; review: number };
  media: { ready: number; processing: number; failed: number };
  awaitingReview: { id: string; title: string; siteId: string; siteName: string; requestedAt: string | null }[];
  scheduled: { id: string; title: string; siteId: string; siteName: string; action: string; runAt: string }[];
  recentlyEdited: { id: string; title: string; siteId: string; siteName: string; status: string; updatedAt: string }[];
}

/** Overview across every site the user can read. All counts respect Row Level Security. */
export async function getDashboardSummary(db: Database, userId: string): Promise<DashboardSummary> {
  return db.asUser(userId, async (tx) => {
    const counts = await tx.query<{
      sites: string;
      drafts: string;
      published: string;
      scheduled: string;
      review: string;
      ready: string;
      processing: string;
      failed: string;
    }>(
      `select (select count(*) from public.sites) as sites,
              (select count(*) from public.content_entries where status = 'draft') as drafts,
              (select count(*) from public.content_entries where status = 'published') as published,
              (select count(*) from public.content_entries where status = 'scheduled') as scheduled,
              (select count(*) from public.content_entries where review_status = 'pending' and status <> 'archived') as review,
              (select count(*) from public.media_assets where status = 'READY') as ready,
              (select count(*) from public.media_assets where status = 'PROCESSING') as processing,
              (select count(*) from public.media_assets where status in ('FAILED', 'REJECTED')) as failed`,
    );
    const review = await tx.query<{ id: string; title: string; site_id: string; site_name: string; review_requested_at: Date | null }>(
      `select e.id, e.title, e.site_id, s.name as site_name, e.review_requested_at from public.content_entries e join public.sites s on s.id = e.site_id
        where e.review_status = 'pending' and e.status <> 'archived' order by e.review_requested_at nulls last limit 8`,
    );
    const sched = await tx.query<{ id: string; title: string; site_id: string; site_name: string; action: string; run_at: Date }>(
      `select e.id, e.title, e.site_id, s.name as site_name, ps.action, ps.run_at from public.publishing_schedules ps
         join public.content_entries e on e.id = ps.entry_id join public.sites s on s.id = e.site_id
        where ps.status = 'queued' order by ps.run_at limit 8`,
    );
    const recent = await tx.query<{ id: string; title: string; site_id: string; site_name: string; status: string; updated_at: Date }>(
      `select e.id, e.title, e.site_id, s.name as site_name, e.status, e.updated_at from public.content_entries e join public.sites s on s.id = e.site_id
        where e.status <> 'archived' order by e.updated_at desc limit 8`,
    );
    const c = counts.rows[0]!;
    return {
      sites: Number(c.sites),
      entries: { drafts: Number(c.drafts), published: Number(c.published), scheduled: Number(c.scheduled), review: Number(c.review) },
      media: { ready: Number(c.ready), processing: Number(c.processing), failed: Number(c.failed) },
      awaitingReview: review.rows.map((r) => ({
        id: r.id,
        title: r.title,
        siteId: r.site_id,
        siteName: r.site_name,
        requestedAt: r.review_requested_at?.toISOString() ?? null,
      })),
      scheduled: sched.rows.map((r) => ({
        id: r.id,
        title: r.title,
        siteId: r.site_id,
        siteName: r.site_name,
        action: r.action,
        runAt: r.run_at.toISOString(),
      })),
      recentlyEdited: recent.rows.map((r) => ({
        id: r.id,
        title: r.title,
        siteId: r.site_id,
        siteName: r.site_name,
        status: r.status,
        updatedAt: r.updated_at.toISOString(),
      })),
    };
  });
}
