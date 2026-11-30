import type { Metadata } from "next";
import Link from "next/link";
import { BLOCKS, getBlock } from "@nexus-cms/blocks";
import { listReusableBlocks } from "@nexus-cms/content";
import {
  Alert,
  Badge,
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
  Button,
  buttonVariants,
} from "@nexus-cms/ui";
import { Blocks, SearchX } from "lucide-react";
import { DeleteBlockButton } from "@/components/dashboard/delete-buttons";
import { formatDateTime, pageParam, param, timeAgo, withParams } from "@/components/dashboard/format";
import { NewBlockDialog } from "@/components/dashboard/new-block-dialog";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Reusable blocks" };

const PAGE_SIZE = 25;

export default async function BlocksPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { user, site } = await loadSite(siteId);
  const blocks = await listReusableBlocks(container().db, user.id, site.id);
  const base = `/dashboard/sites/${site.id}/blocks`;
  const q = (param(sp["q"]) ?? "").trim().slice(0, 120);
  const page = pageParam(sp["page"]);
  const all = blocks.ok ? blocks.value : [];
  const filtered = q ? all.filter((b) => b.name.toLowerCase().includes(q.toLowerCase()) || b.blockType.includes(q.toLowerCase())) : all;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const items = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const blockTypes = BLOCKS.map((b) => ({ type: b.type, label: b.label, description: b.description, category: b.category }));
  const now = Date.now();

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Reusable blocks"
        description="Blocks you edit once and use in many entries. Changes show up everywhere the block is used."
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${site.id}` }, { label: "Reusable blocks" }]}
        actions={<NewBlockDialog siteId={site.id} blockTypes={blockTypes} />}
      />
      {!blocks.ok ? (
        <Alert tone="danger" title="Could not load blocks">
          {blocks.error.message}
        </Alert>
      ) : all.length === 0 ? (
        <EmptyState
          icon={<Blocks />}
          title="No reusable blocks yet"
          description="Create a block such as a call to action or a pricing table, then insert it into any page or post."
          action={<NewBlockDialog siteId={site.id} blockTypes={blockTypes} />}
        />
      ) : (
        <>
          <form method="get" action={base} role="search" aria-label="Search blocks" className="flex max-w-md items-end gap-2">
            <div className="grid flex-1 gap-2">
              <Label htmlFor="blocks-q">Search</Label>
              <Input id="blocks-q" type="search" name="q" defaultValue={q} placeholder="Name or block type" />
            </div>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
          {items.length === 0 ? (
            <EmptyState
              icon={<SearchX />}
              title="No matching blocks"
              action={
                <Link href={base} className={buttonVariants("secondary")}>
                  Clear search
                </Link>
              }
            />
          ) : (
            <div className="rounded-lg border border-border bg-surface">
              <Table scrollLabel="Reusable blocks" data-testid="block-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Block</TableHead>
                    <TableHead>Used by</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((b) => (
                    <TableRow key={b.id} data-testid="block-row">
                      <TableCell>
                        <Link href={`${base}/${b.id}`} className="font-medium text-fg hover:text-primary hover:underline">
                          {b.name}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge>{getBlock(b.blockType)?.label ?? b.blockType}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-fg">
                        {b.usageCount === 0 ? "Not used" : `${b.usageCount} ${b.usageCount === 1 ? "entry" : "entries"}`}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-fg">
                        <time dateTime={b.updatedAt} title={formatDateTime(b.updatedAt)}>
                          {timeAgo(b.updatedAt, now)}
                        </time>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Link href={`${base}/${b.id}`} className={buttonVariants("ghost", "sm")} aria-label={`Edit ${b.name}`}>
                            Edit
                          </Link>
                          <DeleteBlockButton siteId={site.id} id={b.id} name={b.name} iconOnly />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <Pagination page={page} pageCount={pageCount} hrefForPage={(p) => withParams(base, { q, page: p === 1 ? undefined : p })} />
        </>
      )}
    </div>
  );
}
