import type { Metadata } from "next";
import Link from "next/link";
import { listContentTypes, listEntries, listSiteMedia, type ListEntriesInput } from "@nexus-cms/content";
import {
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
  buttonVariants,
} from "@nexus-cms/ui";
import { ExternalLink, FileText } from "lucide-react";
import { CreateEntryForm } from "@/components/dashboard/create-forms";
import { singular, timeAgo, withParams } from "@/components/dashboard/format";
import { NewEntryDialog } from "@/components/dashboard/new-entry-dialog";
import { EntryStatusBadges } from "@/components/dashboard/status-badge";
import { SiteMediaUploader } from "@/components/site-media-uploader";
import { container } from "@/server/container";
import { loadSite, publicSitePath } from "@/server/site";

export const metadata: Metadata = { title: "Website" };

export default async function SiteOverviewPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { user, site } = await loadSite(siteId);
  const db = container().db;
  const count = async (status: ListEntriesInput["status"]) => {
    const r = await listEntries(db, user.id, { siteId: site.id, status, pageSize: 1 });
    return r.ok ? r.value.total : 0;
  };
  const [drafts, published, scheduled, review, recent, media, types] = await Promise.all([
    count("draft"),
    count("published"),
    count("scheduled"),
    count("review"),
    listEntries(db, user.id, { siteId: site.id, pageSize: 8, sort: "updated" }),
    listSiteMedia(db, user.id, site.id, { limit: 500 }),
    listContentTypes(db, user.id, site.id),
  ]);
  const base = `/dashboard/sites/${site.id}`;
  const publicPath = publicSitePath(site);
  const mediaItems = media.ok ? media.value : [];
  const processing = mediaItems.filter((m) => m.status === "PROCESSING" || m.status === "UPLOADED").length;
  const typeList = types.ok ? types.value : [];
  const postType = typeList.find((t) => t.key === "post");
  const pageType = typeList.find((t) => t.key === "page");
  const now = Date.now();

  const stats = [
    { label: "Drafts", value: drafts, href: withParams(`${base}/content`, { status: "draft" }) },
    { label: "Published", value: published, href: withParams(`${base}/content`, { status: "published" }) },
    { label: "Scheduled", value: scheduled, href: withParams(`${base}/content`, { status: "scheduled" }) },
    { label: "In review", value: review, href: withParams(`${base}/content`, { status: "review" }) },
    { label: "Media", value: mediaItems.length, href: `${base}/media`, extra: processing ? `${processing} processing` : undefined },
  ];

  return (
    <div className="grid gap-8">
      <PageHeader
        title={site.name}
        description={
          <>
            Public address:{" "}
            <a
              href={publicPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
              data-testid="site-public-link"
            >
              {publicPath}
              <ExternalLink aria-hidden="true" className="size-3" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </>
        }
        actions={
          <>
            {pageType ? <NewEntryDialog siteId={site.id} typeKey="page" typeLabel={singular(pageType.name)} variant="secondary" /> : null}
            {postType ? <NewEntryDialog siteId={site.id} typeKey="post" typeLabel={singular(postType.name)} /> : null}
          </>
        }
      />

      <section aria-label="Site totals">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
          {stats.map((s) => (
            <div key={s.label} className="relative rounded-lg border border-border bg-surface p-4 transition-colors hover:border-primary/60">
              <dt className="text-sm text-muted-fg">
                <Link href={s.href} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {s.label}
                </Link>
              </dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums text-fg">{s.value.toLocaleString("en")}</dd>
              {s.extra ? <dd className="mt-1 text-xs text-warning">{s.extra}</dd> : null}
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle as="h2" className="text-base">
              Recent entries
            </CardTitle>
            <Link href={`${base}/content`} className={buttonVariants("ghost", "sm")}>
              View all
            </Link>
          </CardHeader>
          <CardContent>
            {recent.ok && recent.value.items.length > 0 ? (
              <Table scrollLabel="Recent entries" data-testid="article-list">
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recent.value.items.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="max-w-72">
                        <Link href={`/dashboard/entries/${e.id}`} className="block truncate font-medium text-fg hover:text-primary hover:underline">
                          {e.title || "Untitled"}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-fg">{singular(e.typeName)}</TableCell>
                      <TableCell>
                        <EntryStatusBadges
                          status={e.status}
                          reviewStatus={e.reviewStatus}
                          scheduledFor={e.scheduledFor}
                          hasUnpublishedChanges={e.hasUnpublishedChanges}
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-fg">
                        <time dateTime={e.updatedAt}>{timeAgo(e.updatedAt, now)}</time>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState
                icon={<FileText />}
                headingLevel={3}
                title="No content yet"
                description="Write your first post with the form on this page, or create a page."
              />
            )}
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          {postType ? (
            <Card>
              <CardHeader>
                <CardTitle as="h2" className="text-base">
                  Quick draft
                </CardTitle>
                <CardDescription>Start a {singular(postType.name).toLowerCase()} and continue in the editor.</CardDescription>
              </CardHeader>
              <CardContent>
                <CreateEntryForm siteId={site.id} typeKey="post" label="New article title" submit="Create article" placeholder="My first article" />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="grid gap-1.5">
                <CardTitle as="h2" className="text-base">
                  Upload media
                </CardTitle>
                <CardDescription>Images are scanned and processed before they can be used.</CardDescription>
              </div>
              <Link href={`${base}/media`} className={buttonVariants("ghost", "sm")}>
                Library
              </Link>
            </CardHeader>
            <CardContent>
              <SiteMediaUploader siteId={site.id} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
