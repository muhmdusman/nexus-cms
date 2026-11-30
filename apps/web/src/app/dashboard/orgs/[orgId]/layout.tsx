import { notFound } from "next/navigation";
import { listMyOrganizations } from "@nexus-cms/content";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

/** Membership check above the loading boundaries: organizations the user does not belong to return HTTP 404. */
export default async function OrganizationLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const user = await requireUser(`/dashboard/orgs/${orgId}/members`);
  const orgs = await listMyOrganizations(container().db, user.id);
  if (!orgs.some((o) => o.id === orgId)) notFound();
  return children;
}
