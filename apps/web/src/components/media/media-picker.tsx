"use client";

import { FileText, Film, ImageIcon, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Alert, Button, cn, Dialog, DialogClose, DialogContent, DialogFooter, EmptyState, Input, Skeleton } from "@nexus-cms/ui";
import { getPickerMediaAction, listPickerMediaAction, type PickerMedia } from "@/actions/media";
import { MediaUploader } from "@/components/media-uploader";
import { dashboardMediaUrl } from "@/lib/media-url";
import type { UploadKind } from "@/lib/upload";

export type { PickerMedia };

export interface MediaPickerProps {
  siteId: string;
  /** Restrict to one kind. Default: all kinds. */
  kind?: UploadKind;
  /** Selected asset id, or null. */
  value: string | null;
  /** Called with the new asset id (null when cleared) and its details. */
  onChange: (assetId: string | null, media: PickerMedia | null) => void;
  /** Text of the choose button. Default depends on `kind`. */
  label?: string;
  disabled?: boolean;
  /** Show the upload area inside the dialog. Default true. */
  allowUpload?: boolean;
  /** Show a "Remove" button when something is selected. Default true. */
  allowClear?: boolean;
  /** id for the choose button (for an external <label htmlFor>). */
  id?: string;
  className?: string;
}

const NOUN: Record<UploadKind | "any", string> = { image: "image", video: "video", document: "document", any: "file" };
const ALL_KINDS: readonly UploadKind[] = ["image", "video", "document"];

function KindIcon({ kind, className }: { kind: string; className?: string }) {
  const Icon = kind === "video" ? Film : kind === "document" ? FileText : ImageIcon;
  return <Icon className={className} aria-hidden />;
}

/** Small preview for a media item: the thumbnail variant when there is one, otherwise a kind icon. */
export function MediaThumb({ media, className }: { media: Pick<PickerMedia, "id" | "kind" | "thumbnail" | "altText" | "filename">; className?: string }) {
  return (
    <div className={cn("flex items-center justify-center overflow-hidden rounded-md bg-muted", className)}>
      {media.thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element -- member-only, access-checked route; not optimizable by next/image
        <img src={dashboardMediaUrl(media.id, media.thumbnail)} alt={media.altText ?? ""} className="size-full object-cover" loading="lazy" decoding="async" />
      ) : (
        <KindIcon kind={media.kind} className="size-6 text-muted-fg" />
      )}
    </div>
  );
}

/**
 * Field control for choosing a ready media item of a site, with search and an upload area inside the dialog.
 * Stable API: `<MediaPicker siteId kind? value onChange />`.
 */
export function MediaPicker({
  siteId,
  kind,
  value,
  onChange,
  label,
  disabled = false,
  allowUpload = true,
  allowClear = true,
  id,
  className,
}: MediaPickerProps) {
  const noun = NOUN[kind ?? "any"];
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<PickerMedia | null>(null);
  const [selectedError, setSelectedError] = useState<string | null>(null);

  // Load details of the current value (initial value or one set from outside).
  useEffect(() => {
    if (!value) {
      setSelected(null);
      setSelectedError(null);
      return;
    }
    if (selected?.id === value) return;
    let cancelled = false;
    void getPickerMediaAction({ siteId, assetId: value }).then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setSelected(r.value);
        setSelectedError(null);
      } else {
        setSelected(null);
        setSelectedError(r.code === "not_found" ? "The selected file no longer exists." : r.message);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the value or site changes
  }, [siteId, value]);

  const choose = (m: PickerMedia) => {
    setSelected(m);
    setSelectedError(null);
    onChange(m.id, m);
    setOpen(false);
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)} data-testid="media-picker">
      {value ? (
        selected ? (
          <div className="flex min-w-0 items-center gap-3">
            <MediaThumb media={selected} className="size-14 shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{selected.title || selected.filename}</p>
              <p className="truncate text-xs text-muted-fg">{selected.filename}</p>
            </div>
          </div>
        ) : selectedError ? (
          <p className="text-sm text-danger">{selectedError}</p>
        ) : (
          <div className="flex items-center gap-3" aria-busy="true">
            <Skeleton className="size-14 rounded-md" />
            <Skeleton className="h-4 w-32" />
          </div>
        )
      ) : (
        <p className="text-sm text-muted-fg">No {noun} selected</p>
      )}
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={disabled} onClick={() => setOpen(true)} {...(id ? { id } : {})}>
          {label ?? (value ? `Change ${noun}` : `Choose ${noun}`)}
        </Button>
        {allowClear && value ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => {
              setSelected(null);
              onChange(null, null);
            }}
          >
            Remove
          </Button>
        ) : null}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        {open ? <PickerDialog siteId={siteId} kind={kind} noun={noun} value={value} allowUpload={allowUpload} onChoose={choose} /> : null}
      </Dialog>
    </div>
  );
}

function PickerDialog({
  siteId,
  kind,
  noun,
  value,
  allowUpload,
  onChoose,
}: {
  siteId: string;
  kind: UploadKind | undefined;
  noun: string;
  value: string | null;
  allowUpload: boolean;
  onChoose: (m: PickerMedia) => void;
}) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: PickerMedia[]; page: number; pageCount: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [uploadError, setUploadError] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(() => {
    const mine = ++requestId.current;
    startLoading(async () => {
      const r = await listPickerMediaAction({ siteId, page, ...(kind ? { kind } : {}), ...(query ? { q: query } : {}) });
      if (mine !== requestId.current) return;
      if (r.ok) {
        setData(r.value);
        setError(null);
      } else {
        setError(r.message);
      }
    });
  }, [kind, page, query, siteId]);

  useEffect(load, [load]);

  const onUploaded = async (assetId: string) => {
    const r = await getPickerMediaAction({ siteId, assetId });
    if (r.ok) onChoose(r.value);
    else setUploadError(r.message);
  };

  return (
    <DialogContent
      title={`Choose ${noun === "image" ? "an image" : `a ${noun}`}`}
      description="Only files that finished processing are listed."
      className="max-w-3xl"
    >
      <div className="grid gap-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-fg" aria-hidden />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, title or alt text"
            aria-label="Search media"
            className="pl-9"
          />
        </div>

        {error ? (
          <Alert tone="danger" title="Could not load media">
            {error}{" "}
            <Button variant="link" size="sm" className="h-auto px-0" onClick={load}>
              Try again
            </Button>
          </Alert>
        ) : null}

        <div aria-busy={loading} aria-live="polite" className="min-h-48">
          {!data && !error ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="aspect-square rounded-md" />
              ))}
            </div>
          ) : data && data.items.length === 0 ? (
            <EmptyState
              headingLevel={3}
              icon={<KindIcon kind={kind ?? "image"} />}
              title={query ? "No matches" : `No ${noun}s yet`}
              description={query ? "Try a different search." : allowUpload ? "Upload one below." : "Upload files in the media library first."}
            />
          ) : data ? (
            <ul className={cn("grid grid-cols-2 gap-3 sm:grid-cols-4", loading && "opacity-60")}>
              {data.items.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => onChoose(m)}
                    aria-pressed={m.id === value}
                    className={cn(
                      "group grid w-full gap-1.5 rounded-lg border p-1.5 text-left outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring",
                      m.id === value ? "border-primary ring-1 ring-primary" : "border-border",
                    )}
                  >
                    <MediaThumb media={m} className="aspect-square w-full" />
                    <span className="truncate px-0.5 text-xs font-medium text-fg">{m.title || m.filename}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {data && data.pageCount > 1 ? (
          <div className="flex items-center justify-between text-sm text-muted-fg">
            <Button variant="secondary" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span>
              Page {data.page} of {data.pageCount}
            </span>
            <Button variant="secondary" size="sm" disabled={page >= data.pageCount || loading} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        ) : null}

        {allowUpload ? (
          <div className="grid gap-2 border-t border-border pt-4">
            {uploadError ? <Alert tone="danger">{uploadError}</Alert> : null}
            <MediaUploader
              siteId={siteId}
              multiple={false}
              kinds={kind ? [kind] : ALL_KINDS}
              appearance="dropzone"
              label={`Upload a new ${noun}`}
              onReady={(m) => void onUploaded(m.assetId)}
            />
          </div>
        ) : null}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="secondary">Cancel</Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  );
}
