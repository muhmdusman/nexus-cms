import type { Metadata } from "next";
import Link from "next/link";
import { listContentTypes } from "@nexus-cms/content";
import { Alert, Badge, EmptyState, PageHeader, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, buttonVariants } from "@nexus-cms/ui";
import { Plus, Shapes } from "lucide-react";
import { DeleteContentTypeButton } from "@/components/dashboard/delete-buttons";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Content types" };

export default async function ContentTypesPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { user, site } = await loadSite(siteId);
  const types = await listContentTypes(container().db, user.id, site.id);
  const base = `/dashboard/sites/${site.id}/types`;

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Content types"
        description="The kinds of content this website has, their addresses and their fields."
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${site.id}` }, { label: "Content types" }]}
        actions={
          site.canManage ? (
            <Link href={`${base}/new`} className={buttonVariants("primary")}>
              <Plus aria-hidden="true" />
              New content type
            </Link>
          ) : undefined
        }
      />
      {!types.ok ? (
        <Alert tone="danger" title="Could not load content types">
          {types.error.message}
        </Alert>
      ) : types.value.length === 0 ? (
        <EmptyState icon={<Shapes />} title="No content types" description="This website has no content types yet." />
      ) : (
        <div className="rounded-lg border border-border bg-surface">
          <Table scrollLabel="Content types" data-testid="type-table">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Key</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>Fields</TableHead>
                <TableHead>Entries</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.value.map((t) => (
                <TableRow key={t.id} data-testid="type-row" data-type-key={t.key}>
                  <TableCell>
                    <Link href={`${base}/${t.key}`} className="font-medium text-fg hover:text-primary hover:underline">
                      {t.name}
                    </Link>
                    {t.isBuiltin ? (
                      <Badge className="ml-2" tone="neutral">
                        Built-in
                      </Badge>
                    ) : null}
                    {t.description ? <span className="block max-w-80 truncate text-xs text-muted-fg">{t.description}</span> : null}
                  </TableCell>
                  <TableCell>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{t.key}</code>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-fg">/{t.urlPrefix ? `${t.urlPrefix}/` : ""}slug</TableCell>
                  <TableCell className="text-muted-fg">{t.fields.length}</TableCell>
                  <TableCell>
                    <Link href={`/dashboard/sites/${site.id}/content?type=${encodeURIComponent(t.key)}`} className="text-primary hover:underline">
                      {t.entryCount.toLocaleString("en")}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Link href={`${base}/${t.key}`} className={buttonVariants("ghost", "sm")} aria-label={`${site.canManage ? "Edit" : "View"} ${t.name}`}>
                        {site.canManage ? "Edit" : "View"}
                      </Link>
                      {site.canManage && !t.isBuiltin ? <DeleteContentTypeButton siteId={site.id} typeKey={t.key} name={t.name} iconOnly /> : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
