import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getEntry, getRevision, listRevisions, type EntryDetail, type SiteDetail } from "@nexus-cms/content";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Pagination, buttonVariants, cn } from "@nexus-cms/ui";
import { LocalTime } from "@/components/editor/publishing-panel";
import { renderMemberDocument } from "@/components/editor/render-document";
import { RestoreRevisionButton } from "@/components/editor/restore-revision-button";
import { entryOptions } from "@/server/blocks";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";
import { loadSite, publicSitePath } from "@/server/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entry history", robots: { index: false, follow: false } };

const PAGE_SIZE = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EntryHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ entryId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { entryId } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/dashboard/entries/${entryId}/history`);
  const db = container().db;

  const [entryRes, history] = await Promise.all([getEntry(db, user.id, entryId, entryOptions), listRevisions(db, user.id, entryId)]);
  if (!history.ok) notFound();
  // A stored document that no longer validates still has a history: that is how it gets repaired.
  if (!entryRes.ok && entryRes.error.code !== "invalid_document") notFound();
  const entry: EntryDetail | null = entryRes.ok ? entryRes.value : null;
  const site: SiteDetail | null = entry ? (await loadSite(entry.siteId, `/dashboard/entries/${entryId}/history`)).site : null;

  const { revisions, versions } = history.value;
  const pageCount = Math.max(1, Math.ceil(revisions.length / PAGE_SIZE));
  const pageParam = Number(typeof sp.page === "string" ? sp.page : "1");
  const page = Number.isInteger(pageParam) && pageParam >= 1 && pageParam <= pageCount ? pageParam : 1;
  const shown = revisions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const requested = typeof sp.revision === "string" && UUID_RE.test(sp.revision) ? sp.revision : null;
  const selectedId = requested ?? revisions[0]?.id ?? null;

  const revision = selectedId ? await getRevision(db, user.id, entryId, selectedId, entryOptions) : null;
  if (requested && revision && !revision.ok) notFound();
  const rev = revision?.ok ? revision.value : null;
  const rendered = rev?.document && site ? await renderMemberDocument({ userId: user.id, site, doc: rev.document }) : null;

  const href = (p: Record<string, string | number | null>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) if (v !== null && v !== "") q.set(k, String(v));
    const s = q.toString();
    return `/dashboard/entries/${entryId}/history${s ? `?${s}` : ""}`;
  };
  const title = entry?.title ?? rev?.title ?? "Entry";
  const canEdit = entry?.canEdit ?? true;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="History"
        description={`Revisions and published versions of “${title}”.`}
        breadcrumbs={[
          ...(site && entry
            ? [
                { label: site.name, href: `/dashboard/sites/${site.id}` },
                { label: entry.type.name, href: `/dashboard/sites/${site.id}/content?type=${encodeURIComponent(entry.typeKey)}` },
              ]
            : []),
          { label: title, href: `/dashboard/entries/${entryId}` },
          { label: "History" },
        ]}
        actions={
          <Link href={`/dashboard/entries/${entryId}`} className={buttonVariants("secondary", "md")}>
            Back to editor
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle as="h2">Revisions</CardTitle>
            </CardHeader>
            <CardContent>
              {revisions.length === 0 ? (
                <EmptyState
                  headingLevel={3}
                  title="No revisions yet"
                  description="A revision is saved every few minutes while you edit, and every time the entry is published."
                />
              ) : (
                <div className="grid gap-3">
                  <ol className="grid gap-1" data-testid="revision-list">
                    {shown.map((r) => (
                      <li key={r.id}>
                        <Link
                          href={href({ revision: r.id, page: page > 1 ? page : null })}
                          aria-current={r.id === selectedId ? "true" : undefined}
                          className={cn("grid gap-0.5 rounded-md px-3 py-2 text-sm hover:bg-surface-2", r.id === selectedId && "bg-muted")}
                        >
                          <span className="font-medium">
                            Revision {r.number}
                            {r.id === revisions[0]?.id ? (
                              <Badge tone="neutral" className="ml-2">
                                Latest
                              </Badge>
                            ) : null}
                          </span>
                          <span className="truncate text-xs text-muted-fg">
                            <LocalTime iso={r.createdAt} />
                            {r.author ? ` · ${r.author}` : ""}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                  <Pagination page={page} pageCount={pageCount} hrefForPage={(p) => href({ page: p, revision: requested })} />
                  {revisions.length >= 100 ? <p className="text-xs text-muted-fg">Showing the latest 100 revisions.</p> : null}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle as="h2">Published versions</CardTitle>
            </CardHeader>
            <CardContent>
              {versions.length === 0 ? (
                <EmptyState headingLevel={3} title="Never published" description="Each publish creates a version that the public site serves." />
              ) : (
                <ol className="grid gap-2 text-sm" data-testid="version-list">
                  {versions.map((v) => (
                    <li key={v.id} className="grid gap-0.5 rounded-md border border-border px-3 py-2">
                      <span className="font-medium">
                        Version {v.number}: {v.title}
                      </span>
                      <span className="text-xs text-muted-fg">
                        <LocalTime iso={v.publishedAt} />
                        {v.publishedBy ? ` · ${v.publishedBy}` : ""}
                      </span>
                      {v.path ? <span className="break-all text-xs text-muted-fg">{site ? `${publicSitePath(site)}${v.path}` : v.path}</span> : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="min-w-0">
          {rev ? (
            <>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid gap-1">
                    <CardTitle as="h2">Revision {rev.number}</CardTitle>
                    <p className="text-sm text-muted-fg">
                      Saved <LocalTime iso={rev.createdAt} />
                    </p>
                  </div>
                  {canEdit ? <RestoreRevisionButton entryId={entryId} revisionId={rev.id} revisionNumber={rev.number} /> : null}
                </div>
              </CardHeader>
              <CardContent>
                <article data-testid="revision-view">
                  <h3 className="mb-3 text-3xl font-semibold tracking-tight">{rev.title}</h3>
                  {rev.summary ? <p className="mb-6 text-muted-fg">{rev.summary}</p> : null}
                  {rendered ? (
                    <div className="prose dark:prose-invert max-w-none">{rendered.body}</div>
                  ) : rev.document ? (
                    <Alert tone="info">The body of this revision cannot be shown here, but it can be restored.</Alert>
                  ) : (
                    <p className="text-sm text-muted-fg">This revision has no body.</p>
                  )}
                </article>
              </CardContent>
            </>
          ) : (
            <CardContent className="py-10">
              <EmptyState headingLevel={2} title="Nothing to show" description="Select a revision to see its content." />
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}
