import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ASSIGNABLE_ROLES, listMembers, listMyOrganizations, ROLE_DESCRIPTIONS } from "@nexus-cms/content";
import { changeRoleAction, removeMemberAction, revokeInvitationAction } from "@/actions/members";
import { InviteForm } from "@/components/invite-form";
import { Badge, Button, Card } from "@/components/ui";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Members" };

const label = (role: string) => role.toLowerCase().replace(/_/g, " ");

export default async function MembersPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const user = await requireUser(`/dashboard/orgs/${orgId}/members`);
  const c = container();
  const org = (await listMyOrganizations(c.db, user.id)).find((o) => o.id === orgId);
  const data = await listMembers(c.db, user.id, orgId);
  if (!org || !data.ok) notFound();
  const { members, invitations, canManage } = data.value;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/dashboard" className="text-sm text-brand-700 hover:underline">
          &larr; All websites
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Members of {org.name}</h1>
      </div>

      {canManage ? (
        <Card className="space-y-3">
          <h2 className="text-lg font-medium">Invite someone</h2>
          <InviteForm organizationId={orgId} roles={ASSIGNABLE_ROLES.map((r) => ({ value: r, label: label(r), description: ROLE_DESCRIPTIONS[r] }))} />
        </Card>
      ) : null}

      <section aria-labelledby="members-heading" className="space-y-3">
        <h2 id="members-heading" className="text-lg font-medium">
          People
        </h2>
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white" data-testid="member-list">
          {members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-email={m.email}>
              <div>
                <div className="font-medium">
                  {m.email} {m.userId === user.id ? <span className="text-xs font-normal text-neutral-500">(you)</span> : null}
                </div>
                <div className="text-xs text-neutral-500">Joined {new Date(m.joinedAt).toLocaleDateString("en", { dateStyle: "medium" })}</div>
              </div>
              {canManage ? (
                <div className="flex items-center gap-2">
                  <form action={changeRoleAction} className="flex items-center gap-2">
                    <input type="hidden" name="organizationId" value={orgId} />
                    <input type="hidden" name="memberId" value={m.userId} />
                    <select name="role" defaultValue={m.role} aria-label={`Role for ${m.email}`} className="rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm">
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {label(r)}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="secondary">
                      Save
                    </Button>
                  </form>
                  <form action={removeMemberAction}>
                    <input type="hidden" name="organizationId" value={orgId} />
                    <input type="hidden" name="memberId" value={m.userId} />
                    <Button type="submit" variant="ghost" aria-label={`Remove ${m.email}`}>
                      Remove
                    </Button>
                  </form>
                </div>
              ) : (
                <Badge>{label(m.role)}</Badge>
              )}
            </li>
          ))}
        </ul>
      </section>

      {canManage && invitations.length > 0 ? (
        <section aria-labelledby="invites-heading" className="space-y-3">
          <h2 id="invites-heading" className="text-lg font-medium">
            Pending invitations
          </h2>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white" data-testid="invitation-list">
            {invitations.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="font-medium">{i.email}</div>
                  <div className="text-xs text-neutral-500">
                    {label(i.role)} &middot; expires {new Date(i.expiresAt).toLocaleDateString("en", { dateStyle: "medium" })}
                  </div>
                </div>
                <form action={revokeInvitationAction}>
                  <input type="hidden" name="organizationId" value={orgId} />
                  <input type="hidden" name="invitationId" value={i.id} />
                  <Button type="submit" variant="ghost">
                    Revoke
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
