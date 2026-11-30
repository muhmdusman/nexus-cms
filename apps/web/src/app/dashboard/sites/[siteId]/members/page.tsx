import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { ASSIGNABLE_SITE_ROLES, listSiteMembers, ROLE_DESCRIPTIONS, type AssignableRole } from "@nexus-cms/content";
import {
  Alert,
  Badge,
  buttonVariants,
  Card,
  CardContent,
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
import { SiteRoleSelect } from "@/components/members/member-actions";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Site members" };

const label = (role: string) => role.charAt(0) + role.slice(1).toLowerCase().replace(/_/g, " ");

export default async function SiteMembersPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { user, site } = await loadSite(siteId, `/dashboard/sites/${siteId}/members`);
  const r = await listSiteMembers(container().db, user.id, siteId);
  const orgMembers = `/dashboard/orgs/${site.organizationId}/members`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Site members"
        description="Give organization members an extra role on this site only. A site role adds permissions; it never removes what the organization role allows."
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${siteId}` }, { label: "Members" }]}
        actions={
          <Link href={orgMembers} className={buttonVariants("secondary", "sm")}>
            Organization members
          </Link>
        }
      />

      {!r.ok ? (
        <Alert tone="danger" title="Could not load members">
          {r.error.message}
        </Alert>
      ) : (
        <>
          {!r.value.canManage ? <Alert tone="info">Only organization admins can change site roles.</Alert> : null}
          {r.value.members.length === 0 ? (
            <EmptyState
              icon={<Users />}
              title="No members"
              description="Invite people to the organization first."
              action={
                <Link href={orgMembers} className={buttonVariants("primary", "sm")}>
                  Invite people
                </Link>
              }
            />
          ) : (
            <Table scrollLabel="Site members" data-testid="site-member-list">
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Organization role</TableHead>
                  <TableHead>Site role</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.value.members.map((m) => (
                  <TableRow key={m.userId} data-email={m.email}>
                    <TableCell>
                      <div className="font-medium text-fg">
                        {m.displayName ?? m.email} {m.userId === user.id ? <span className="text-xs font-normal text-muted-fg">(you)</span> : null}
                      </div>
                      {m.displayName ? <div className="text-xs text-muted-fg">{m.email}</div> : null}
                    </TableCell>
                    <TableCell>
                      <Badge tone={m.organizationRole === "ORGANIZATION_ADMIN" ? "primary" : "neutral"}>{label(m.organizationRole)}</Badge>
                    </TableCell>
                    <TableCell>
                      {r.value.canManage ? (
                        <SiteRoleSelect siteId={siteId} memberId={m.userId} email={m.email} role={m.siteRole} roles={ASSIGNABLE_SITE_ROLES} disabled={false} />
                      ) : m.siteRole ? (
                        <Badge tone="info">{label(m.siteRole)}</Badge>
                      ) : (
                        <span className="text-sm text-muted-fg">No extra role</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <Card>
            <CardHeader>
              <CardTitle as="h2">What site roles allow</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {ASSIGNABLE_SITE_ROLES.map((role) => (
                  <div key={role}>
                    <dt className="font-medium text-fg">{label(role)}</dt>
                    <dd className="text-muted-fg">{ROLE_DESCRIPTIONS[role as AssignableRole]}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
