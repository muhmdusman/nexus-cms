import type { Metadata } from "next";
import Link from "next/link";
import { listMyOrganizations } from "@nexus-cms/content";
import { createOrganizationAction, createSiteAction } from "@/actions/content";
import { SimpleForm } from "@/components/simple-form";
import { Card } from "@/components/ui";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireUser("/dashboard");
  const orgs = await listMyOrganizations(container().db, user.id);

  if (orgs.length === 0) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to NEXUS CMS</h1>
        <p className="text-neutral-600">An organization owns your websites and the people who work on them. Create yours to get started.</p>
        <Card>
          <SimpleForm action={createOrganizationAction} name="name" label="Organization name" placeholder="Acme Inc." submit="Create organization" />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold tracking-tight">Your websites</h1>
      {orgs.map((org) => (
        <section key={org.id} className="space-y-3" aria-labelledby={`org-${org.id}`}>
          <h2 id={`org-${org.id}`} className="text-lg font-medium">
            {org.name} <span className="text-sm font-normal text-neutral-500">/{org.slug}</span>
          </h2>
          <Link href={`/dashboard/orgs/${org.id}/members`} className="text-sm text-brand-700 hover:underline">
            Members and invitations
          </Link>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {org.sites.map((site) => (
              <Link key={site.id} href={`/dashboard/sites/${site.id}`} className="rounded-lg border border-neutral-200 bg-white p-5 shadow-xs transition hover:border-brand-500">
                <div className="font-medium">{site.name}</div>
                <div className="mt-1 text-sm text-neutral-500">
                  /s/{org.slug}/{site.slug}
                </div>
              </Link>
            ))}
            <Card>
              <SimpleForm action={createSiteAction} name="name" label="New website" placeholder="My blog" submit="Create website" hidden={{ organizationId: org.id }} inline={false} />
            </Card>
          </div>
        </section>
      ))}
    </div>
  );
}
