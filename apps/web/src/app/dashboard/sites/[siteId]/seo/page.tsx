import type { Metadata } from "next";
import Link from "next/link";
import { listContentTypes, listRedirects, listSiteMedia } from "@nexus-cms/content";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  buttonVariants,
} from "@nexus-cms/ui";
import { ExternalLink, Route, SearchX } from "lucide-react";
import { DeleteRedirectButton } from "@/components/dashboard/delete-buttons";
import { formatDate, pageParam, param, withParams } from "@/components/dashboard/format";
import { RedirectDialog } from "@/components/dashboard/redirect-dialog";
import { SeoSettingsForm, SitemapTypesForm } from "@/components/dashboard/seo-forms";
import { container } from "@/server/container";
import { loadSite, publicSitePath } from "@/server/site";

export const metadata: Metadata = { title: "SEO" };

const PAGE_SIZE = 25;

export default async function SeoPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { user, site } = await loadSite(siteId);
  const db = container().db;
  const q = (param(sp["q"]) ?? "").slice(0, 200);
  const page = pageParam(sp["page"]);
  const [redirects, media, types] = await Promise.all([
    listRedirects(db, user.id, { siteId: site.id, q, page, pageSize: PAGE_SIZE }),
    listSiteMedia(db, user.id, site.id, { onlyReady: true, limit: 500 }),
    listContentTypes(db, user.id, site.id),
  ]);
  const base = `/dashboard/sites/${site.id}/seo`;
  const publicPath = publicSitePath(site);
  const canManageRedirects = redirects.ok && redirects.value.canManage;

  return (
    <div className="grid gap-8">
      <PageHeader
        title="SEO"
        description="Redirects, site-wide search settings and the sitemap."
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${site.id}` }, { label: "SEO" }]}
        actions={
          <>
            <a href={`${publicPath}/sitemap.xml`} target="_blank" rel="noreferrer" className={buttonVariants("secondary", "sm")}>
              Sitemap
              <ExternalLink aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            <a href="/robots.txt" target="_blank" rel="noreferrer" className={buttonVariants("secondary", "sm")}>
              robots.txt
              <ExternalLink aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </>
        }
      />

      <section aria-labelledby="redirects-heading" className="grid gap-4" id="redirects">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-1">
            <h2 id="redirects-heading" className="text-lg font-semibold text-fg">
              Redirects
            </h2>
            <p className="text-sm text-muted-fg">
              Republishing an entry under a new address adds a 301 redirect automatically. Add your own for moved or removed pages.
            </p>
          </div>
          {canManageRedirects ? <RedirectDialog siteId={site.id} /> : null}
        </div>
        <form method="get" action={base} role="search" aria-label="Search redirects" className="flex max-w-md items-end gap-2">
          <div className="grid flex-1 gap-2">
            <Label htmlFor="redirect-q">Search</Label>
            <Input id="redirect-q" type="search" name="q" defaultValue={q} placeholder="Path or destination" />
          </div>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        {!redirects.ok ? (
          <Alert tone="danger" title="Could not load redirects">
            {redirects.error.message}
          </Alert>
        ) : redirects.value.items.length === 0 ? (
          q ? (
            <EmptyState
              icon={<SearchX />}
              headingLevel={3}
              title="No matching redirects"
              action={
                <Link href={base} className={buttonVariants("secondary")}>
                  Clear search
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={<Route />}
              headingLevel={3}
              title="No redirects yet"
              description="Redirects keep old links and search rankings working when addresses change."
            />
          )
        ) : (
          <>
            <div className="rounded-lg border border-border bg-surface">
              <Table scrollLabel="Redirects" data-testid="redirect-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Hits</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {redirects.value.items.map((r) => (
                    <TableRow key={r.id} data-testid="redirect-row">
                      <TableCell className="max-w-64">
                        <code className="block truncate text-xs">{r.sourcePath}</code>
                        {!r.isActive ? <Badge tone="warning">Inactive</Badge> : null}
                      </TableCell>
                      <TableCell className="max-w-72">
                        <code className="block truncate text-xs">{r.destination}</code>
                      </TableCell>
                      <TableCell>
                        <Badge tone={r.type === "301" || r.type === "308" ? "info" : "neutral"}>{r.type}</Badge>
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-fg">{r.hitCount.toLocaleString("en")}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-fg">{formatDate(r.createdAt)}</TableCell>
                      <TableCell>
                        {canManageRedirects ? (
                          <div className="flex justify-end gap-1">
                            <RedirectDialog
                              siteId={site.id}
                              redirect={{ id: r.id, sourcePath: r.sourcePath, destination: r.destination, type: r.type, isActive: r.isActive }}
                            />
                            <DeleteRedirectButton siteId={site.id} id={r.id} source={r.sourcePath} />
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination
              page={page}
              pageCount={redirects.value.pageCount}
              hrefForPage={(p) => withParams(base, { q, page: p === 1 ? undefined : p }) + "#redirects"}
            />
          </>
        )}
      </section>

      <Card id="site-seo">
        <CardHeader>
          <CardTitle as="h2" className="text-lg">
            Site SEO
          </CardTitle>
          <CardDescription>Defaults for titles, descriptions, social sharing and structured data.</CardDescription>
        </CardHeader>
        <CardContent>
          <SeoSettingsForm
            siteId={site.id}
            initial={site.settings.seo}
            media={media.ok ? media.value.map((m) => ({ id: m.id, filename: m.filename })) : []}
            canManage={site.canManage}
          />
        </CardContent>
      </Card>

      <Card id="sitemap">
        <CardHeader>
          <CardTitle as="h2" className="text-lg">
            Sitemap
          </CardTitle>
          <CardDescription>
            Published entries of the selected types are listed in{" "}
            <a href={`${publicPath}/sitemap.xml`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              {publicPath}/sitemap.xml
            </a>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SitemapTypesForm
            siteId={site.id}
            types={types.ok ? types.value.map((t) => ({ key: t.key, name: t.name })) : []}
            selected={site.sitemapTypes}
            canManage={site.canManage && canManageRedirects}
          />
        </CardContent>
      </Card>
    </div>
  );
}
