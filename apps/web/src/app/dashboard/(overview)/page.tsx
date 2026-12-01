import type { Metadata } from "next";
import Link from "next/link";
import { getDashboardSummary, listActivity, listMyOrganizations, type DashboardSummary } from "@nexus-cms/content";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, buttonVariants } from "@nexus-cms/ui";
import { Activity, CalendarClock, ExternalLink, FileText, Globe, ImageIcon, MessageSquareWarning, PenLine, Users } from "lucide-react";
import { CreateOrganizationForm, CreateSiteForm } from "@/components/dashboard/create-forms";
import { formatDateTime, timeAgo } from "@/components/dashboard/format";
import { EntryStatusBadges } from "@/components/dashboard/status-badge";
import { ActivityList } from "@/components/dashboard/activity-list";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireUser("/dashboard");
  const db = container().db;
  const orgs = await listMyOrganizations(db, user.id);

  if (orgs.length === 0) {
    return (
      <div className="mx-auto grid max-w-lg gap-6 py-6">
        <div className="grid gap-2 text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-fg">Welcome to NEXUS CMS</h1>
          <p className="text-muted-fg">An organization owns your websites and the people who work on them. Create yours to get started.</p>
        </div>
        <Card id="create-organization">
          <CardContent className="pt-6">
            <CreateOrganizationForm layout="stacked" />
          </CardContent>
        </Card>
        <p className="text-center text-sm text-muted-fg">Invited to an existing organization? Open the link in your invitation email.</p>
      </div>
    );
  }

  const [summary, activity] = await Promise.all([
    getDashboardSummary(db, user.id),
    Promise.all(orgs.slice(0, 5).map((o) => listActivity(db, user.id, { organizationId: o.id, pageSize: 10 }))).then((rs) =>
      rs
        .flatMap((r) => (r.ok ? r.value.items : []))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 10),
    ),
  ]);
  const now = Date.now();

  return (
    <div className="grid gap-10">
      <header className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-3xl">Overview</h1>
        <p className="text-sm text-muted-fg sm:text-base">Everything across the websites you can access.</p>
      </header>

      <Stats summary={summary} />

      <div className="grid gap-6 lg:grid-cols-2">
        <EntryListCard
          title="Awaiting review"
          icon={<MessageSquareWarning aria-hidden="true" className="size-4 text-warning" />}
          empty="Nothing is waiting for review."
          testId="awaiting-review"
          items={summary.awaitingReview.map((e) => ({
            id: e.id,
            title: e.title,
            siteName: e.siteName,
            meta: e.requestedAt ? `requested ${timeAgo(e.requestedAt, now)}` : "review requested",
          }))}
        />
        <EntryListCard
          title="Scheduled"
          icon={<CalendarClock aria-hidden="true" className="size-4 text-primary" />}
          empty="No publishing is scheduled."
          testId="scheduled-items"
          items={summary.scheduled.map((e) => ({
            id: e.id,
            title: e.title,
            siteName: e.siteName,
            meta: `${e.action === "unpublish" ? "Unpublish" : "Publish"} ${formatDateTime(e.runAt)}`,
          }))}
        />
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle as="h2" className="flex items-center gap-2 text-base">
              <PenLine aria-hidden="true" className="size-4 text-muted-fg" />
              Recently edited
            </CardTitle>
          </CardHeader>
          <CardContent>
            {summary.recentlyEdited.length === 0 ? (
              <p className="text-sm text-muted-fg">No content yet. Open a website and write your first post.</p>
            ) : (
              <ul className="divide-y divide-border" data-testid="recently-edited">
                {summary.recentlyEdited.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <Link href={`/dashboard/entries/${e.id}`} className="block truncate font-medium text-fg hover:text-primary hover:underline">
                        {e.title || "Untitled"}
                      </Link>
                      <p className="text-xs text-muted-fg">
                        {e.siteName} · <time dateTime={e.updatedAt}>{timeAgo(e.updatedAt, now)}</time>
                      </p>
                    </div>
                    <EntryStatusBadges status={e.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="flex items-center gap-2 text-base">
              <Activity aria-hidden="true" className="size-4 text-muted-fg" />
              Recent activity
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ActivityList items={activity} now={now} />
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="websites-heading" className="grid gap-6">
        <h2 id="websites-heading" className="text-xl font-semibold tracking-tight text-fg">
          Your websites
        </h2>
        {orgs.map((org) => (
          <section key={org.id} aria-labelledby={`org-${org.id}`} className="grid gap-3" data-testid="organization">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id={`org-${org.id}`} className="text-lg font-medium text-fg">
                {org.name} <span className="text-sm font-normal text-muted-fg">/{org.slug}</span>
              </h3>
              <Link href={`/dashboard/orgs/${org.id}/members`} className={buttonVariants("ghost", "sm")}>
                <Users aria-hidden="true" />
                Members and invitations
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {org.sites.map((site) => (
                <Card key={site.id} className="relative flex flex-col justify-between transition-colors hover:border-primary/60">
                  <CardHeader>
                    <Link
                      href={`/dashboard/sites/${site.id}`}
                      className="text-base font-semibold text-fg after:absolute after:inset-0 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {site.name}
                    </Link>
                    <CardDescription className="truncate">
                      /s/{org.slug}/{site.slug}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex items-center gap-2 text-sm text-muted-fg">
                    <Globe aria-hidden="true" className="size-4" />
                    <a
                      href={`/s/${org.slug}/${site.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="relative z-10 inline-flex items-center gap-1 hover:text-primary hover:underline"
                    >
                      View site
                      <ExternalLink aria-hidden="true" className="size-3" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  </CardContent>
                </Card>
              ))}
              <Card className="border-dashed">
                <CardContent className="pt-6">
                  <CreateSiteForm organizationId={org.id} />
                </CardContent>
              </Card>
            </div>
            {org.sites.length === 0 ? <p className="text-sm text-muted-fg">This organization has no websites yet. Create the first one above.</p> : null}
          </section>
        ))}
      </section>

      <Card id="create-organization" className="max-w-2xl">
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            New organization
          </CardTitle>
          <CardDescription>Separate team, separate websites and billing boundary.</CardDescription>
        </CardHeader>
        <CardContent>
          <CreateOrganizationForm />
        </CardContent>
      </Card>
    </div>
  );
}

function Stats({ summary }: { summary: DashboardSummary }) {
  const items = [
    { label: "Websites", value: summary.sites, icon: <Globe />, testId: "stat-sites" },
    { label: "Drafts", value: summary.entries.drafts, icon: <FileText />, testId: "stat-drafts" },
    { label: "Published", value: summary.entries.published, icon: <FileText />, testId: "stat-published" },
    { label: "Scheduled", value: summary.entries.scheduled, icon: <CalendarClock />, testId: "stat-scheduled" },
    { label: "In review", value: summary.entries.review, icon: <MessageSquareWarning />, testId: "stat-review" },
    {
      label: "Media processing",
      value: summary.media.processing,
      icon: <ImageIcon />,
      testId: "stat-media-processing",
      extra: `${summary.media.ready} ready${summary.media.failed ? `, ${summary.media.failed} failed or rejected` : ""}`,
    },
  ];
  return (
    <section aria-label="Totals">
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {items.map((s) => (
          <div key={s.label} className="rounded-lg border border-border bg-surface p-4" data-testid={s.testId}>
            <dt className="flex items-center gap-2 text-sm text-muted-fg [&_svg]:size-4">
              <span aria-hidden="true">{s.icon}</span>
              {s.label}
            </dt>
            <dd className="mt-2 text-2xl font-semibold tabular-nums text-fg">{s.value.toLocaleString("en")}</dd>
            {s.extra ? <dd className="mt-1 text-xs text-muted-fg">{s.extra}</dd> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

function EntryListCard({
  title,
  icon,
  empty,
  items,
  testId,
}: {
  title: string;
  icon: React.ReactNode;
  empty: string;
  testId: string;
  items: { id: string; title: string; siteName: string; meta: string }[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2 text-base">
          {icon}
          {title}
          {items.length > 0 ? <Badge>{items.length}</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-fg">{empty}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid={testId}>
            {items.map((e) => (
              <li key={e.id} className="py-2.5">
                <Link href={`/dashboard/entries/${e.id}`} className="block truncate font-medium text-fg hover:text-primary hover:underline">
                  {e.title || "Untitled"}
                </Link>
                <p className="text-xs text-muted-fg">
                  {e.siteName} · {e.meta}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
