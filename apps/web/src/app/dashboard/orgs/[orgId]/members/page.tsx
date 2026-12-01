import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Mail, Users } from "lucide-react";
import { ASSIGNABLE_ROLES, listMembers, listMyOrganizations, ROLE_DESCRIPTIONS } from "@nexus-cms/content";
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nexus-cms/ui";
import { InviteForm } from "@/components/invite-form";
import { MemberRowActions, RevokeInvitationButton } from "@/components/members/member-actions";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Members" };

const label = (role: string) => role.charAt(0) + role.slice(1).toLowerCase().replace(/_/g, " ");
const date = (iso: string) => new Date(iso).toLocaleDateString("en", { dateStyle: "medium" });

export default async function MembersPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const user = await requireUser(`/dashboard/orgs/${orgId}/members`);
  const c = container();
  const [orgs, data] = await Promise.all([listMyOrganizations(c.db, user.id), listMembers(c.db, user.id, orgId)]);
  const org = orgs.find((o) => o.id === orgId);
  if (!org || !data.ok) notFound();
  const { members, invitations, canManage } = data.value;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Members of ${org.name}`}
        description="Organization roles apply to every website in the organization. Site roles can add permissions on one site."
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: org.name }, { label: "Members" }]}
      />

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2">Invite someone</CardTitle>
            <CardDescription>They receive an email with a link that works once and expires in 7 days.</CardDescription>
          </CardHeader>
          <CardContent>
            <InviteForm organizationId={orgId} roles={ASSIGNABLE_ROLES.map((r) => ({ value: r, label: label(r), description: ROLE_DESCRIPTIONS[r] }))} />
          </CardContent>
        </Card>
      ) : (
        <Alert tone="info">Only organization admins can invite people or change roles.</Alert>
      )}

      <section aria-labelledby="members-heading" className="space-y-3">
        <h2 id="members-heading" className="flex items-center gap-2 text-lg font-semibold text-fg">
          <Users className="size-5 text-muted-fg" aria-hidden /> People <Badge>{members.length}</Badge>
        </h2>
        <Table scrollLabel="Members" data-testid="member-list">
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>Role</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => (
              <TableRow key={m.userId} data-email={m.email}>
                <TableCell>
                  <div className="font-medium text-fg">
                    {m.displayName ?? m.email} {m.userId === user.id ? <span className="text-xs font-normal text-muted-fg">(you)</span> : null}
                  </div>
                  {m.displayName ? <div className="text-xs text-muted-fg">{m.email}</div> : null}
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-fg">{date(m.joinedAt)}</TableCell>
                <TableCell>
                  {canManage ? (
                    <MemberRowActions
                      organizationId={orgId}
                      memberId={m.userId}
                      email={m.email}
                      role={m.role}
                      roles={ASSIGNABLE_ROLES}
                      isSelf={m.userId === user.id}
                    />
                  ) : (
                    <Badge tone={m.role === "ORGANIZATION_ADMIN" ? "primary" : "neutral"}>{label(m.role)}</Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      {canManage ? (
        <section aria-labelledby="invites-heading" className="space-y-3">
          <h2 id="invites-heading" className="flex items-center gap-2 text-lg font-semibold text-fg">
            <Mail className="size-5 text-muted-fg" aria-hidden /> Pending invitations
          </h2>
          {invitations.length === 0 ? (
            <EmptyState
              headingLevel={3}
              title="No pending invitations"
              description="Invitations you send appear here until they are accepted, revoked or expire."
              className="p-6"
            />
          ) : (
            <Table scrollLabel="Pending invitations" data-testid="invitation-list">
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium text-fg">{i.email}</TableCell>
                    <TableCell>
                      <Badge>{label(i.role)}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-fg">{date(i.expiresAt)}</TableCell>
                    <TableCell className="text-right">
                      <RevokeInvitationButton organizationId={orgId} invitationId={i.id} email={i.email} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      ) : null}
    </div>
  );
}
