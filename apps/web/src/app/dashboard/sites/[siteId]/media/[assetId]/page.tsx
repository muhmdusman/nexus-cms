import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, FileText } from "lucide-react";
import { getMediaDetail, type MediaDetail } from "@nexus-cms/media";
import {
  Alert,
  Badge,
  buttonVariants,
  Card,
  CardContent,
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
} from "@nexus-cms/ui";
import { CopyButton } from "@/components/media/copy-button";
import { DeleteMediaButton, MediaDetailsForm } from "@/components/media/media-details-form";
import { formatDateTime, formatDimensions, formatDuration, formatSize, KIND_LABELS, mediaStatus } from "@/components/media/media-format";
import { ProcessingRefresher } from "@/components/media/processing-refresher";
import { dashboardMediaUrl } from "@/lib/media-url";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Media details" };

const ENTRY_STATUS_TONE: Record<string, "success" | "warning" | "neutral" | "info"> = { published: "success", scheduled: "info", in_review: "warning" };

function Preview({ d }: { d: MediaDetail }) {
  const has = (variant: string, format: string) => d.variants.some((v) => v.variant === variant && v.format === format);
  if (d.status !== "READY") {
    return (
      <div className="flex aspect-video items-center justify-center rounded-lg bg-muted text-sm text-muted-fg">
        {mediaStatus(d.status).pending ? "Preview available once processing finishes." : "No preview: this file was not accepted."}
      </div>
    );
  }
  if (d.kind === "video" && has("video", "mp4")) {
    const poster = has("poster", "webp") ? dashboardMediaUrl(d.id, "poster") : has("large", "webp") ? dashboardMediaUrl(d.id, "large") : undefined;
    return (
      <video
        controls
        preload="metadata"
        className="w-full rounded-lg bg-black"
        {...(poster ? { poster } : {})}
        {...(d.width && d.height ? { width: d.width, height: d.height } : {})}
        data-testid="media-preview"
      >
        <source src={dashboardMediaUrl(d.id, "video")} type="video/mp4" />
        Your browser cannot play this video.
      </video>
    );
  }
  if (d.kind === "document" && has("file", d.variants.find((v) => v.variant === "file")?.format ?? "")) {
    const pages = typeof d.metadata.pages === "number" ? d.metadata.pages : null;
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-lg bg-muted p-10 text-center" data-testid="media-preview">
        <FileText className="size-12 text-muted-fg" aria-hidden />
        <p className="text-sm text-fg">
          {d.filename}
          {pages ? ` \u00b7 ${pages} ${pages === 1 ? "page" : "pages"}` : ""}
        </p>
        <a href={dashboardMediaUrl(d.id, "file")} className={buttonVariants("secondary", "sm")} download>
          <Download aria-hidden /> Download PDF
        </a>
      </div>
    );
  }
  const variant = ["large", "medium", "small", "poster", "thumbnail"].find((v) => has(v, "webp"));
  if (!variant) return <div className="flex aspect-video items-center justify-center rounded-lg bg-muted text-sm text-muted-fg">No preview available.</div>;
  const size = d.variants.find((v) => v.variant === variant && v.format === "webp");
  return (
    <picture>
      {has(variant, "avif") ? <source type="image/avif" srcSet={dashboardMediaUrl(d.id, variant, "avif")} /> : null}
      {}
      <img
        src={dashboardMediaUrl(d.id, variant)}
        alt={d.altText ?? ""}
        className="mx-auto max-h-[70vh] w-auto rounded-lg bg-muted object-contain"
        {...(size?.width ? { width: size.width } : {})}
        {...(size?.height ? { height: size.height } : {})}
        data-testid="media-preview"
      />
    </picture>
  );
}

export default async function MediaDetailPage({ params }: { params: Promise<{ siteId: string; assetId: string }> }) {
  const { siteId, assetId } = await params;
  const { user, site } = await loadSite(siteId, `/dashboard/sites/${siteId}/media/${assetId}`);
  const r = await getMediaDetail(container().db, user.id, assetId);
  if (!r.ok) {
    if (r.error.code === "not_found" || r.error.code === "invalid_input") notFound();
    return (
      <Alert tone="danger" title="Could not load this file">
        {r.error.message}
      </Alert>
    );
  }
  const d = r.value;
  if (d.siteId !== siteId) notFound();
  const status = mediaStatus(d.status);
  const base = `/dashboard/sites/${siteId}/media`;
  const scanner = typeof d.metadata.scanner === "string" ? d.metadata.scanner : null;

  const facts: [string, string | null][] = [
    ["File name", d.filename],
    ["Kind", KIND_LABELS[d.kind] ?? d.kind],
    ["Type", d.mimeType],
    ["Size", formatSize(d.sizeBytes)],
    ["Dimensions", formatDimensions(d.width, d.height)],
    ["Duration", formatDuration(d.durationSeconds)],
    ["Uploaded", formatDateTime(d.createdAt)],
    ["Visibility", d.isPublic ? "Public (used on the live site)" : "Private"],
    ["Scanned with", scanner],
    ["SHA-256", d.checksum],
  ];

  return (
    <div className="space-y-6">
      <ProcessingRefresher active={status.pending} intervalMs={3000} />
      <PageHeader
        title={d.title || d.filename}
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${siteId}` }, { label: "Media", href: base }, { label: d.title || d.filename }]}
        actions={
          <>
            <Badge tone={status.tone} data-testid="media-status">
              {status.label}
            </Badge>
            <Link href={base} className={buttonVariants("secondary", "sm")}>
              Back to library
            </Link>
          </>
        }
      />

      {d.status === "REJECTED" || d.status === "FAILED" ? (
        <Alert tone="danger" title={d.status === "REJECTED" ? "This file was rejected" : "Processing failed"}>
          {d.rejectionReason ?? "No reason was recorded."} Delete it and upload a different file.
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card className="p-4">
            <Preview d={d} />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle as="h2">Used in</CardTitle>
            </CardHeader>
            <CardContent>
              {d.usage.length === 0 ? (
                <EmptyState headingLevel={3} title="Not used yet" description="Entries that reference this file are listed here." className="p-6" />
              ) : (
                <Table scrollLabel="Entries using this file">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Entry</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Field</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.usage.map((u) => (
                      <TableRow key={`${u.entryId}-${u.field}`}>
                        <TableCell>
                          <Link href={`/dashboard/entries/${u.entryId}`} className="font-medium text-fg hover:text-primary hover:underline">
                            {u.title || "Untitled"}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <Badge tone={ENTRY_STATUS_TONE[u.status] ?? "neutral"}>{u.status.replace(/_/g, " ")}</Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{u.field}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {d.inPublishedUse ? (
                <p className="mt-3 text-sm text-muted-fg">Published content or the site settings use this file, so it cannot be deleted.</p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle as="h2">Processed versions</CardTitle>
            </CardHeader>
            <CardContent>
              {d.variants.length === 0 ? (
                <p className="text-sm text-muted-fg">None yet.</p>
              ) : (
                <Table scrollLabel="Processed versions">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Version</TableHead>
                      <TableHead>Format</TableHead>
                      <TableHead>Dimensions</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead>
                        <span className="sr-only">Open</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.variants.map((v) => (
                      <TableRow key={`${v.variant}-${v.format}`}>
                        <TableCell className="font-medium">{v.variant}</TableCell>
                        <TableCell className="uppercase">{v.format}</TableCell>
                        <TableCell>{formatDimensions(v.width, v.height) ?? "\u2014"}</TableCell>
                        <TableCell>{formatSize(v.sizeBytes)}</TableCell>
                        <TableCell className="text-right">
                          {v.variant === "original" ? (
                            <span className="text-xs text-muted-fg">Private</span>
                          ) : d.status === "READY" ? (
                            <a
                              href={dashboardMediaUrl(d.id, v.variant, v.format)}
                              target="_blank"
                              rel="noopener"
                              className="text-sm text-primary hover:underline"
                            >
                              Open
                              <span className="sr-only">
                                {" "}
                                {v.variant} {v.format}
                              </span>
                            </a>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle as="h2">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <MediaDetailsForm siteId={siteId} assetId={d.id} title={d.title} altText={d.altText} kind={d.kind} canManage={d.canManage} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle as="h2">Information</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3 text-sm">
                {facts
                  .filter((f): f is [string, string] => f[1] !== null)
                  .map(([k, v]) => (
                    <div key={k} className="grid gap-0.5">
                      <dt className="text-muted-fg">{k}</dt>
                      <dd className={k === "SHA-256" ? "break-all font-mono text-xs text-fg" : "break-words text-fg"}>{v}</dd>
                    </div>
                  ))}
                <div className="grid gap-1">
                  <dt className="text-muted-fg">Asset ID</dt>
                  <dd className="flex items-center gap-2">
                    <code className="truncate font-mono text-xs text-fg">{d.id}</code>
                    <CopyButton value={d.id} label="Copy ID" variant="ghost" />
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {d.canManage ? (
            <Card className="border-danger/40">
              <CardHeader>
                <CardTitle as="h2">Delete</CardTitle>
              </CardHeader>
              <CardContent>
                <DeleteMediaButton siteId={siteId} assetId={d.id} filename={d.filename} inPublishedUse={d.inPublishedUse} />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
