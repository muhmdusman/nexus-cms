import type { Metadata } from "next";
import Link from "next/link";
import { listContentTypes, listEntries, listMembers, type ListEntriesInput } from "@nexus-cms/content";
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Pagination,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  buttonVariants,
} from "@nexus-cms/ui";
import { FileText, SearchX } from "lucide-react";
import { EntryRowActions } from "@/components/dashboard/entry-row-actions";
import { formatDateTime, pageParam, param, singular, timeAgo, withParams } from "@/components/dashboard/format";
import { NewEntryDialog } from "@/components/dashboard/new-entry-dialog";
import { EntryStatusBadges } from "@/components/dashboard/status-badge";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Content" };

const STATUSES = [
  { value: "active", label: "All except archived" },
  { value: "draft", label: "Draft" },
  { value: "published", label: "Published" },
  { value: "scheduled", label: "Scheduled" },
  { value: "review", label: "Review pending" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "Everything" },
] as const;

const SORTS = [
  { value: "updated-desc", label: "Recently updated" },
  { value: "updated-asc", label: "Least recently updated" },
  { value: "created-desc", label: "Newest" },
  { value: "created-asc", label: "Oldest" },
  { value: "published-desc", label: "Recently published" },
  { value: "title-asc", label: "Title A–Z" },
  { value: "title-desc", label: "Title Z–A" },
] as const;

const PAGE_SIZE = 25;

type Search = Record<string, string | string[] | undefined>;

export default async function ContentListPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<Search> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { user, site } = await loadSite(siteId);
  const db = container().db;

  const typeKey = param(sp["type"]) ?? "";
  const statusRaw = param(sp["status"]) ?? "active";
  const status = (STATUSES.some((s) => s.value === statusRaw) ? statusRaw : "active") as NonNullable<ListEntriesInput["status"]>;
  const q = (param(sp["q"]) ?? "").slice(0, 200);
  const author = param(sp["author"]) ?? "";
  const sortRaw = param(sp["sort"]) ?? "updated-desc";
  const sortValue = SORTS.some((s) => s.value === sortRaw) ? sortRaw : "updated-desc";
  const [sort, dir] = sortValue.split("-") as [NonNullable<ListEntriesInput["sort"]>, "asc" | "desc"];
  const page = pageParam(sp["page"]);

  const [types, entries, members] = await Promise.all([
    listContentTypes(db, user.id, site.id),
    listEntries(db, user.id, {
      siteId: site.id,
      type: typeKey || undefined,
      status,
      q: q || undefined,
      authorId: author || undefined,
      sort,
      dir,
      page,
      pageSize: PAGE_SIZE,
    }),
    listMembers(db, user.id, site.organizationId),
  ]);
  const typeList = types.ok ? types.value : [];
  const type = typeList.find((t) => t.key === typeKey);
  const authors = members.ok ? members.value.members : [];
  const base = `/dashboard/sites/${site.id}/content`;
  const current = { type: typeKey, status: status === "active" ? "" : status, q, author, sort: sortValue === "updated-desc" ? "" : sortValue };
  const filtered = q !== "" || author !== "" || status !== "active";
  const title = type ? type.name : "All content";
  const now = Date.now();

  return (
    <div className="grid gap-6">
      <PageHeader
        title={title}
        description={type?.description ?? (type ? `Entries of the ${type.name} type.` : "Every entry on this website.")}
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${site.id}` }, ...(type ? [{ label: "Content", href: base }] : []), { label: title }]}
        actions={
          type ? (
            <NewEntryDialog siteId={site.id} typeKey={type.key} typeLabel={singular(type.name)} />
          ) : (
            <>
              {typeList
                .filter((t) => t.key === "post" || t.key === "page")
                .map((t) => (
                  <NewEntryDialog
                    key={t.key}
                    siteId={site.id}
                    typeKey={t.key}
                    typeLabel={singular(t.name)}
                    variant={t.key === "post" ? "primary" : "secondary"}
                  />
                ))}
            </>
          )
        }
      />

      {typeKey && !type ? <Alert tone="warning" title="Unknown content type">{`This website has no content type "${typeKey}".`}</Alert> : null}

      <form
        method="get"
        action={base}
        className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto]"
        role="search"
        aria-label="Filter content"
        data-testid="content-filters"
      >
        <div className="grid gap-2">
          <Label htmlFor="content-q">Search</Label>
          <Input id="content-q" name="q" type="search" defaultValue={q} placeholder="Title or address" maxLength={200} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="content-type">Type</Label>
          <Select
            id="content-type"
            name="type"
            defaultValue={typeKey}
            options={[{ value: "", label: "All types" }, ...typeList.map((t) => ({ value: t.key, label: t.name }))]}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="content-status">Status</Label>
          <Select id="content-status" name="status" defaultValue={status} options={STATUSES} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="content-author">Author</Label>
          <Select
            id="content-author"
            name="author"
            defaultValue={author}
            options={[{ value: "", label: "Anyone" }, ...authors.map((m) => ({ value: m.userId, label: m.displayName || m.email }))]}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="content-sort">Sort</Label>
          <Select id="content-sort" name="sort" defaultValue={sortValue} options={SORTS} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary">
            Apply
          </Button>
          {filtered || sortValue !== "updated-desc" ? (
            <Link href={withParams(base, { type: typeKey })} className={buttonVariants("ghost")}>
              Reset
            </Link>
          ) : null}
        </div>
      </form>

      {!entries.ok ? (
        <Alert tone="danger" title="Could not load content">
          {entries.error.message}
        </Alert>
      ) : entries.value.items.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={<SearchX />}
            title="No matching entries"
            description="Nothing matches these filters. Try another search or status."
            action={
              <Link href={withParams(base, { type: typeKey })} className={buttonVariants("secondary")}>
                Clear filters
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={<FileText />}
            title={type ? `No ${type.name.toLowerCase()} yet` : "No content yet"}
            description={type ? `Create the first ${singular(type.name).toLowerCase()} for ${site.name}.` : "Create a post or a page to get started."}
            action={type ? <NewEntryDialog siteId={site.id} typeKey={type.key} typeLabel={singular(type.name)} /> : undefined}
          />
        )
      ) : (
        <>
          <p className="text-sm text-muted-fg" aria-live="polite">
            {entries.value.total.toLocaleString("en")} {entries.value.total === 1 ? "entry" : "entries"}
            {entries.value.pageCount > 1 ? ` · page ${entries.value.page} of ${entries.value.pageCount}` : ""}
          </p>
          <div className="rounded-lg border border-border bg-surface">
            <Table scrollLabel={`${title} list`} data-testid="entry-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  {type ? null : <TableHead>Type</TableHead>}
                  <TableHead>Status</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead>Author</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.value.items.map((e) => (
                  <TableRow key={e.id} data-testid="entry-row" data-entry-id={e.id}>
                    <TableCell className="max-w-80">
                      <Link href={`/dashboard/entries/${e.id}`} className="block truncate font-medium text-fg hover:text-primary hover:underline">
                        {e.title || "Untitled"}
                      </Link>
                      <span className="block truncate text-xs text-muted-fg">{e.path}</span>
                    </TableCell>
                    {type ? null : <TableCell className="whitespace-nowrap text-muted-fg">{singular(e.typeName)}</TableCell>}
                    <TableCell>
                      <EntryStatusBadges
                        status={e.status}
                        reviewStatus={e.reviewStatus}
                        scheduledFor={e.scheduledFor}
                        hasUnpublishedChanges={e.hasUnpublishedChanges}
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-fg">
                      <time dateTime={e.updatedAt} title={formatDateTime(e.updatedAt)}>
                        {timeAgo(e.updatedAt, now)}
                      </time>
                    </TableCell>
                    <TableCell className="max-w-48 truncate text-muted-fg">{e.author ? e.author.name || e.author.email : "—"}</TableCell>
                    <TableCell>
                      <EntryRowActions entryId={e.id} title={e.title} status={e.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination
            page={entries.value.page}
            pageCount={entries.value.pageCount}
            hrefForPage={(p) => withParams(base, { ...current, page: p === 1 ? undefined : p })}
          />
        </>
      )}
    </div>
  );
}
