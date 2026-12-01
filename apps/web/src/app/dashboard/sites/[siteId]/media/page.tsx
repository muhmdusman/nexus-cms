import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Film, ImageIcon, ImageOff } from "lucide-react";
import { listMedia, type MediaListItem } from "@nexus-cms/media";
import {
  Alert,
  Badge,
  buttonVariants,
  Card,
  EmptyState,
  PageHeader,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nexus-cms/ui";
import { MediaToolbar } from "@/components/media/media-toolbar";
import { formatDate, formatDimensions, formatDuration, formatSize, KIND_LABELS, mediaStatus } from "@/components/media/media-format";
import { ProcessingRefresher } from "@/components/media/processing-refresher";
import { SiteMediaUploader } from "@/components/site-media-uploader";
import { dashboardMediaUrl } from "@/lib/media-url";
import type { UploadKind } from "@/lib/upload";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Media library" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);

function Thumb({ item, className }: { item: MediaListItem; className: string }) {
  if (item.thumbnail && item.status === "READY") {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- access-checked member route
      <img src={dashboardMediaUrl(item.id, item.thumbnail)} alt={item.altText ?? ""} loading="lazy" decoding="async" className={`${className} object-cover`} />
    );
  }
  const Icon =
    item.status === "REJECTED" || item.status === "FAILED" ? ImageOff : item.kind === "video" ? Film : item.kind === "document" ? FileText : ImageIcon;
  return (
    <div className={`${className} flex items-center justify-center bg-muted`}>
      <Icon className="size-8 text-muted-fg" aria-hidden />
    </div>
  );
}

export default async function MediaLibraryPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<SP> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { user, site } = await loadSite(siteId, `/dashboard/sites/${siteId}/media`);
  const c = container();
  const q = one(sp.q);
  const kind = one(sp.kind);
  const status = one(sp.status);
  const view = one(sp.view) === "list" ? "list" : "grid";
  const page = Math.max(1, Number.parseInt(one(sp.page) ?? "1", 10) || 1);
  const r = await listMedia(c.db, user.id, { siteId, q, kind, status, page, pageSize: view === "list" ? 50 : 48 });

  const limits = c.uploadLimits;
  const kinds: UploadKind[] = limits.videoEnabled ? ["image", "video", "document"] : ["image", "document"];
  const maxBytes = { image: limits.maxBytes, video: limits.maxVideoBytes, document: limits.maxDocumentBytes };
  const base = `/dashboard/sites/${siteId}/media`;
  const hrefForPage = (p: number) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (kind) u.set("kind", kind);
    if (status) u.set("status", status);
    if (view === "list") u.set("view", "list");
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    return s ? `${base}?${s}` : base;
  };
  const filtered = Boolean(q || kind || status);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Media library"
        description={`Images${limits.videoEnabled ? ", videos" : ""} and PDFs for ${site.name}. Every file is scanned and processed before it can be used.`}
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${siteId}` }, { label: "Media" }]}
      />

      <Card className="p-4">
        <SiteMediaUploader siteId={siteId} kinds={kinds} maxBytes={maxBytes} appearance="dropzone" label="Upload files" />
        {!limits.videoEnabled ? <p className="mt-2 text-xs text-muted-fg">Video uploads are turned off on this server.</p> : null}
      </Card>

      <MediaToolbar />

      {!r.ok ? (
        <Alert tone="danger" title="Could not load media">
          {r.error.message}
        </Alert>
      ) : r.value.items.length === 0 ? (
        <EmptyState
          icon={<ImageIcon />}
          title={filtered ? "No media matches these filters" : "No media yet"}
          description={filtered ? "Try a different search or clear the filters." : "Upload images, videos or PDFs above. They appear here once processed."}
          {...(filtered
            ? {
                action: (
                  <Link href={base} className={buttonVariants("secondary", "sm")}>
                    Clear filters
                  </Link>
                ),
              }
            : {})}
        />
      ) : (
        <>
          <ProcessingRefresher active={r.value.items.some((i) => mediaStatus(i.status).pending)} />
          <p className="text-sm text-muted-fg" aria-live="polite">
            {r.value.total} {r.value.total === 1 ? "file" : "files"}
          </p>
          {view === "grid" ? (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" data-testid="media-grid">
              {r.value.items.map((item) => {
                const s = mediaStatus(item.status);
                return (
                  <li key={item.id} data-testid="media-item" data-status={item.status}>
                    <Link
                      href={`${base}/${item.id}`}
                      className="group block overflow-hidden rounded-lg border border-border bg-surface outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="relative">
                        <Thumb item={item} className="aspect-square w-full" />
                        {item.status !== "READY" ? (
                          <Badge tone={s.tone} className="absolute left-2 top-2">
                            {s.label}
                          </Badge>
                        ) : null}
                        {item.kind === "video" && item.durationSeconds !== null ? (
                          <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-xs font-medium text-white">
                            {formatDuration(item.durationSeconds)}
                          </span>
                        ) : null}
                      </div>
                      <div className="p-2">
                        <p className="truncate text-sm font-medium text-fg" title={item.filename}>
                          {item.title || item.filename}
                        </p>
                        <p className="truncate text-xs text-muted-fg">
                          {KIND_LABELS[item.kind]} &middot; {formatSize(item.sizeBytes)}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Table scrollLabel="Media files" data-testid="media-table">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">
                    <span className="sr-only">Preview</span>
                  </TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Dimensions</TableHead>
                  <TableHead>Added</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.value.items.map((item) => {
                  const s = mediaStatus(item.status);
                  return (
                    <TableRow key={item.id} data-testid="media-item" data-status={item.status}>
                      <TableCell>
                        <Thumb item={item} className="size-10 rounded" />
                      </TableCell>
                      <TableCell className="max-w-xs">
                        <Link href={`${base}/${item.id}`} className="block truncate font-medium text-fg hover:text-primary hover:underline">
                          {item.title || item.filename}
                        </Link>
                        {item.title ? <span className="block truncate text-xs text-muted-fg">{item.filename}</span> : null}
                        {item.rejectionReason ? <span className="block truncate text-xs text-danger">{item.rejectionReason}</span> : null}
                      </TableCell>
                      <TableCell>{KIND_LABELS[item.kind]}</TableCell>
                      <TableCell>
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatSize(item.sizeBytes)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDimensions(item.width, item.height) ?? formatDuration(item.durationSeconds) ?? "\u2014"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(item.createdAt)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          <Pagination page={r.value.page} pageCount={r.value.pageCount} hrefForPage={hrefForPage} />
        </>
      )}
    </div>
  );
}
