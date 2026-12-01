import { createHash, randomBytes } from "node:crypto";
import { ok, type Database, type EmailSender } from "@nexus-cms/core";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";
import type { ContentError } from "./types.ts";

/** Roles that can be assigned through the UI. SUPER_ADMIN is platform-level and never assignable here. */
export const ASSIGNABLE_ROLES = ["ORGANIZATION_ADMIN", "SITE_ADMIN", "EDITOR", "AUTHOR", "CONTRIBUTOR", "VIEWER"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const ROLE_DESCRIPTIONS: Record<AssignableRole, string> = {
  ORGANIZATION_ADMIN: "Full control of the organization, members and websites",
  SITE_ADMIN: "Manages websites, settings, domains and content",
  EDITOR: "Edits and publishes all content and media",
  AUTHOR: "Writes and publishes their own articles",
  CONTRIBUTOR: "Writes drafts; an editor publishes them",
  VIEWER: "Read-only access",
};

export interface Member {
  userId: string;
  email: string;
  displayName: string | null;
  role: string;
  joinedAt: string;
}

export interface PendingInvitation {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  createdAt: string;
}

const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const INVITATION_TTL_MS = 7 * 24 * 3600 * 1000;

export async function listMembers(
  db: Database,
  userId: string,
  organizationId: string,
): Promise<ContentResult<{ members: Member[]; invitations: PendingInvitation[]; canManage: boolean }>> {
  if (!UUID_RE.test(organizationId)) return fail("invalid_input", "organizationId must be a uuid");
  return db.asUser(userId, async (tx) => {
    const members = await tx.query<{ user_id: string; email: string; display_name: string | null; role_key: string; created_at: Date }>(
      `select m.user_id, p.email::text as email, p.display_name, m.role_key, m.created_at
         from public.organization_members m join public.profiles p on p.id = m.user_id
        where m.organization_id = $1
        order by (select rank from public.roles where key = m.role_key) desc, p.email`,
      [organizationId],
    );
    if (members.rowCount === 0) return fail("not_found", "Organization not found");
    const manage = await tx.query<{ can: boolean }>(`select private.has_permission($1, null, 'org.members.manage') as can`, [organizationId]);
    const canManage = manage.rows[0]?.can === true;
    const inv = canManage
      ? await tx.query<{ id: string; email: string; role_key: string; expires_at: Date; created_at: Date }>(
          `select id, email::text as email, role_key, expires_at, created_at from public.invitations
            where organization_id = $1 and status = 'pending' and expires_at > now() order by created_at desc`,
          [organizationId],
        )
      : { rows: [] };
    return ok({
      canManage,
      members: members.rows.map((m) => ({
        userId: m.user_id,
        email: m.email,
        displayName: m.display_name,
        role: m.role_key,
        joinedAt: m.created_at.toISOString(),
      })),
      invitations: inv.rows.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role_key,
        expiresAt: i.expires_at.toISOString(),
        createdAt: i.created_at.toISOString(),
      })),
    });
  });
}

const sha256 = (s: string): Buffer => createHash("sha256").update(s, "utf8").digest();

/**
 * Creates an invitation and emails the link. The token is random and only its SHA-256 is stored, so a database
 * leak cannot be used to accept invitations. Permission and role rank are enforced by the database.
 */
export async function inviteMember(
  deps: { db: Database; email: EmailSender; appUrl: string },
  input: { userId: string; organizationId: string; email: string; role: string; organizationName?: string },
): Promise<ContentResult<{ invitationId: string }>> {
  if (!UUID_RE.test(input.organizationId)) return fail("invalid_input", "organizationId must be a uuid");
  const email = input.email.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return fail("invalid_input", "Enter a valid email address");
  if (!(ASSIGNABLE_ROLES as readonly string[]).includes(input.role)) return fail("invalid_input", "Choose a valid role");

  const token = randomBytes(32).toString("base64url");
  let invitationId: string;
  let orgName: string;
  try {
    const created = await deps.db.asUser(input.userId, async (tx) => {
      const org = await tx.query<{ name: string }>(`select name from public.organizations where id = $1`, [input.organizationId]);
      if (!org.rows[0]) return null;
      const already = await tx.query(
        `select 1 from public.organization_members m join public.profiles p on p.id = m.user_id where m.organization_id = $1 and p.email = $2`,
        [input.organizationId, email],
      );
      if (already.rowCount > 0) return "member" as const;
      // A fresh invitation replaces an older pending one for the same address.
      await tx.query(`update public.invitations set status = 'revoked' where organization_id = $1 and email = $2 and status = 'pending'`, [
        input.organizationId,
        email,
      ]);
      const r = await tx.query<{ id: string }>(
        `insert into public.invitations (organization_id, email, role_key, token_hash, invited_by, expires_at) values ($1, $2, $3, $4, $5, $6) returning id`,
        [input.organizationId, email, input.role, sha256(token), input.userId, new Date(Date.now() + INVITATION_TTL_MS)],
      );
      return { id: r.rows[0]!.id, name: org.rows[0].name };
    });
    if (created === null) return fail("not_found", "Organization not found");
    if (created === "member") return fail("invalid_input", "That person is already a member");
    invitationId = created.id;
    orgName = created.name;
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot invite people with that role");
    throw e;
  }

  const link = `${deps.appUrl.replace(/\/$/, "")}/invite/accept?token=${token}`;
  await deps.email.send({
    to: email,
    subject: `You have been invited to ${orgName} on NEXUS CMS`,
    text: `You have been invited to join ${orgName} as ${input.role.toLowerCase().replace(/_/g, " ")}.\n\nAccept the invitation: ${link}\n\nThe link works once and expires in 7 days. If you did not expect this, ignore this message.`,
  });
  return ok({ invitationId });
}

/** Accepts an invitation for the signed-in user. The token must have been sent to that user's email address. */
export async function acceptInvitation(db: Database, userId: string, token: string): Promise<ContentResult<{ organizationId: string }>> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return fail("invalid_input", "This invitation link is not valid");
  try {
    const id = await db.asUser(userId, async (tx) => (await tx.query<{ id: string }>(`select public.accept_invitation($1) as id`, [token])).rows[0]!.id);
    return ok({ organizationId: id });
  } catch (e) {
    if (pgCode(e) === "22023") return fail("invalid_input", "This invitation is invalid, expired, or was sent to a different email address");
    throw e;
  }
}

export async function revokeInvitation(db: Database, userId: string, invitationId: string): Promise<ContentResult<{ revoked: true }>> {
  if (!UUID_RE.test(invitationId)) return fail("invalid_input", "invitationId must be a uuid");
  const r = await db.asUser(userId, (tx) => tx.query(`update public.invitations set status = 'revoked' where id = $1 and status = 'pending'`, [invitationId]));
  return r.rowCount === 1 ? ok({ revoked: true as const }) : fail("not_found", "Invitation not found");
}

export async function changeMemberRole(
  db: Database,
  userId: string,
  input: { organizationId: string; memberId: string; role: string },
): Promise<ContentResult<{ role: string }>> {
  if (!UUID_RE.test(input.organizationId) || !UUID_RE.test(input.memberId)) return fail("invalid_input", "invalid id");
  if (!(ASSIGNABLE_ROLES as readonly string[]).includes(input.role)) return fail("invalid_input", "Choose a valid role");
  try {
    const r = await db.asUser(userId, (tx) =>
      tx.query(`update public.organization_members set role_key = $3 where organization_id = $1 and user_id = $2`, [
        input.organizationId,
        input.memberId,
        input.role,
      ]),
    );
    return r.rowCount === 1 ? ok({ role: input.role }) : fail("forbidden", "You cannot change this member");
  } catch (e) {
    return memberError(e);
  }
}

export async function removeMember(
  db: Database,
  userId: string,
  input: { organizationId: string; memberId: string },
): Promise<ContentResult<{ removed: true }>> {
  if (!UUID_RE.test(input.organizationId) || !UUID_RE.test(input.memberId)) return fail("invalid_input", "invalid id");
  try {
    const r = await db.asUser(userId, (tx) =>
      tx.query(`delete from public.organization_members where organization_id = $1 and user_id = $2`, [input.organizationId, input.memberId]),
    );
    return r.rowCount === 1 ? ok({ removed: true as const }) : fail("forbidden", "You cannot remove this member");
  } catch (e) {
    return memberError(e);
  }
}

function memberError(e: unknown): { ok: false; error: ContentError } {
  if (pgCode(e) === "23514") return fail("invalid_input", "An organization must keep at least one organization admin");
  if (pgCode(e) === "42501") return fail("forbidden", "You cannot change a member with a higher role than yours");
  throw e;
}

// ---------------------------------------------------------------------------- site-level roles

export interface SiteRoleGrant {
  userId: string;
  email: string;
  displayName: string | null;
  organizationRole: string;
  siteRole: string | null;
}

/**
 * Organization members with their optional extra role on one site. A site role adds permissions on that site only;
 * it never removes what the organization role already allows.
 */
export async function listSiteMembers(db: Database, userId: string, siteId: string): Promise<ContentResult<{ members: SiteRoleGrant[]; canManage: boolean }>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  return db.asUser(userId, async (tx) => {
    const site = await tx.query<{ organization_id: string; can: boolean }>(
      `select organization_id, private.has_permission(organization_id, null, 'org.members.manage') as can from public.sites where id = $1`,
      [siteId],
    );
    const s = site.rows[0];
    if (!s) return fail("not_found", "Site not found");
    const r = await tx.query<{ user_id: string; email: string; display_name: string | null; org_role: string; site_role: string | null }>(
      `select m.user_id, p.email::text as email, p.display_name, m.role_key as org_role, sm.role_key as site_role
         from public.organization_members m
         join public.profiles p on p.id = m.user_id
         left join public.site_members sm on sm.site_id = $1 and sm.user_id = m.user_id
        where m.organization_id = $2
        order by p.email`,
      [siteId, s.organization_id],
    );
    return ok({
      canManage: s.can,
      members: r.rows.map((x) => ({ userId: x.user_id, email: x.email, displayName: x.display_name, organizationRole: x.org_role, siteRole: x.site_role })),
    });
  });
}

const SITE_ROLES = ["SITE_ADMIN", "EDITOR", "AUTHOR", "CONTRIBUTOR", "VIEWER"] as const;
export const ASSIGNABLE_SITE_ROLES: readonly string[] = SITE_ROLES;

/** Grants, changes or (with role null) removes a member's site role. Requires org.members.manage and role rank. */
export async function setSiteRole(
  db: Database,
  userId: string,
  input: { siteId: string; memberId: string; role: string | null },
): Promise<ContentResult<{ role: string | null }>> {
  if (!UUID_RE.test(input.siteId) || !UUID_RE.test(input.memberId)) return fail("invalid_input", "invalid id");
  if (input.role !== null && !ASSIGNABLE_SITE_ROLES.includes(input.role)) return fail("invalid_input", "Choose a valid site role");
  try {
    return await db.asUser(userId, async (tx) => {
      const site = await tx.query<{ organization_id: string }>(`select organization_id from public.sites where id = $1`, [input.siteId]);
      const org = site.rows[0]?.organization_id;
      if (!org) return fail("not_found", "Site not found");
      if (input.role === null) {
        await tx.query(`delete from public.site_members where site_id = $1 and user_id = $2`, [input.siteId, input.memberId]);
        const still = await tx.query(`select 1 from public.site_members where site_id = $1 and user_id = $2`, [input.siteId, input.memberId]);
        return still.rowCount === 0 ? ok({ role: null }) : fail("forbidden", "You cannot change site roles");
      }
      const member = await tx.query(`select 1 from public.organization_members where organization_id = $1 and user_id = $2`, [org, input.memberId]);
      if (member.rowCount === 0) return fail("not_found", "That person is not a member of this organization");
      const r = await tx.query(
        `insert into public.site_members (site_id, organization_id, user_id, role_key) values ($1, $2, $3, $4)
         on conflict (site_id, user_id) do update set role_key = excluded.role_key`,
        [input.siteId, org, input.memberId, input.role],
      );
      return r.rowCount === 1 ? ok({ role: input.role }) : fail("forbidden", "You cannot change site roles");
    });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot grant that role");
    throw e;
  }
}
