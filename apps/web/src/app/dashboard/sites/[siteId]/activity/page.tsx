import type { Metadata } from "next";
import Link from "next/link";
import { listActivity } from "@nexus-cms/content";
import { Alert, Button, Card, CardContent, EmptyState, Label, PageHeader, Pagination, Select, buttonVariants } from "@nexus-cms/ui";
import { Activity, Lock } from "lucide-react";
import { ACTIVITY_FILTERS } from "@/components/dashboard/activity-label";
import { ActivityList } from "@/components/dashboard/activity-list";
import { pageParam, param, withParams } from "@/components/dashboard/format";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Activity" };

const PAGE_SIZE = 50;

export default async function ActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { user, site } = await loadSite(siteId);
  const actionRaw = param(sp["action"]) ?? "";
  const action = ACTIVITY_FILTERS.some((f) => f.value === actionRaw) ? actionRaw : "";
  const page = pageParam(sp["page"]);
  const r = await listActivity(container().db, user.id, {
    organizationId: site.organizationId,
    siteId: site.id,
    page,
    pageSize: PAGE_SIZE,
    ...(action ? { action: `${action}.` } : {}),
  });
  const base = `/dashboard/sites/${site.id}/activity`;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Activity"
        description="Who changed what on this website, newest first."
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${site.id}` }, { label: "Activity" }]}
      />
      {!r.ok ? (
        <Alert tone="danger" title="Could not load activity">
          {r.error.message}
        </Alert>
      ) : !r.value.canRead ? (
        <EmptyState icon={<Lock />} title="No access to the activity log" description="Ask an organization admin for a role that can read the audit log." />
      ) : (
        <>
          <form method="get" action={base} className="flex flex-wrap items-end gap-2" aria-label="Filter activity">
            <div className="grid w-56 gap-2">
              <Label htmlFor="activity-action">Show</Label>
              <Select id="activity-action" name="action" defaultValue={action} options={[{ value: "", label: "All activity" }, ...ACTIVITY_FILTERS]} />
            </div>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
            {action ? (
              <Link href={base} className={buttonVariants("ghost")}>
                Reset
              </Link>
            ) : null}
          </form>
          {r.value.items.length === 0 ? (
            <EmptyState
              icon={<Activity />}
              title={action ? "No matching activity" : "No activity yet"}
              description="Changes to content, media and settings appear here."
            />
          ) : (
            <>
              <p className="text-sm text-muted-fg">{r.value.total.toLocaleString("en")} events</p>
              <Card>
                <CardContent className="pt-6">
                  <ActivityList items={r.value.items} now={Date.now()} showSite={false} />
                </CardContent>
              </Card>
              <Pagination page={page} pageCount={r.value.pageCount} hrefForPage={(p) => withParams(base, { action, page: p === 1 ? undefined : p })} />
            </>
          )}
        </>
      )}
    </div>
  );
}
