"use client";

import { CircleAlert, CircleCheck, Loader2, Upload, X } from "lucide-react";
import { useCallback, useId, useRef, useState, type DragEvent } from "react";
import { cn } from "@nexus-cms/ui";
import { acceptFor, kindFor, uploadMedia, UploadError, type UploadKind } from "@/lib/upload";

type ItemState = "uploading" | "processing" | "ready" | "error";
type Item = { key: string; name: string; state: ItemState; progress: number; message?: string };

export interface UploadedMedia {
  assetId: string;
  filename: string;
  kind: UploadKind;
}

export interface MediaUploaderProps {
  siteId: string;
  /** Called once per file when it has been scanned and processed. */
  onReady?: (asset: UploadedMedia) => void;
  multiple?: boolean;
  label?: string;
  /** Kinds this uploader accepts. Default: images only. */
  kinds?: readonly UploadKind[];
  /** Optional client-side size limits per kind (the server enforces them regardless). */
  maxBytes?: Partial<Record<UploadKind, number>>;
  /** "button" (compact, default) or "dropzone" (large drop area). */
  appearance?: "button" | "dropzone";
  className?: string;
}

const KIND_LABEL: Record<UploadKind, string> = { image: "images", video: "videos", document: "PDFs" };
const MAX_PARALLEL = 3;
const MAX_ITEMS = 12;

export const formatBytes = (n: number): string =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/**
 * Pick or drop files; each goes through upload (with progress), malware scan and processing before it reports
 * ready. Errors are shown per file. Keeps `data-testid="media-file-input"` and `data-testid="upload-list"`.
 */
export function MediaUploader({
  siteId,
  onReady,
  multiple = true,
  label = "Upload images",
  kinds = ["image"],
  maxBytes,
  appearance = "button",
  className,
}: MediaUploaderProps) {
  const inputId = useId();
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const patch = useCallback((key: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i))), []);

  const uploadOne = useCallback(
    async (file: File, key: string) => {
      const kind = kindFor(file);
      if (!kind || !kinds.includes(kind)) {
        patch(key, { state: "error", message: `This file type is not accepted here. Allowed: ${kinds.map((k) => KIND_LABEL[k]).join(", ")}.` });
        return;
      }
      const limit = maxBytes?.[kind];
      if (limit && file.size > limit) {
        patch(key, { state: "error", message: `Too large (${formatBytes(file.size)}). The limit for ${KIND_LABEL[kind]} is ${formatBytes(limit)}.` });
        return;
      }
      try {
        const { assetId } = await uploadMedia(siteId, file, {
          onPhase: (phase) => patch(key, { state: phase }),
          onProgress: (f) => patch(key, { progress: f }),
        });
        patch(key, { state: "ready", progress: 1 });
        onReadyRef.current?.({ assetId, filename: file.name, kind });
      } catch (e) {
        patch(key, { state: "error", message: e instanceof UploadError || e instanceof Error ? e.message : "Upload failed" });
      }
    },
    [kinds, maxBytes, patch, siteId],
  );

  async function handle(list: FileList | File[] | null) {
    if (!list) return;
    const files = Array.from(list).slice(0, multiple ? 50 : 1);
    if (files.length === 0) return;
    const queued = files.map((file) => ({ file, key: `${file.name}-${crypto.randomUUID()}` }));
    setItems((cur) =>
      [...queued.map(({ file, key }) => ({ key, name: file.name, state: "uploading" as const, progress: 0 })), ...cur].slice(
        0,
        Math.max(MAX_ITEMS, queued.length),
      ),
    );
    let next = 0;
    const worker = async () => {
      while (next < queued.length) {
        const q = queued[next++]!;
        await uploadOne(q.file, q.key);
      }
    };
    await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, queued.length) }, worker));
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void handle(e.dataTransfer.files);
  };
  const dragProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop,
  };

  const input = (
    <input
      id={inputId}
      type="file"
      accept={acceptFor(kinds)}
      multiple={multiple}
      className="sr-only"
      data-testid="media-file-input"
      onChange={(e) => {
        void handle(e.target.files);
        e.target.value = "";
      }}
    />
  );

  return (
    <div className={cn("space-y-3", className)}>
      {appearance === "dropzone" ? (
        <label
          htmlFor={inputId}
          {...dragProps}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors focus-within:ring-2 focus-within:ring-ring",
            dragging ? "border-primary bg-primary/5" : "border-border bg-surface hover:bg-surface-2",
          )}
        >
          <Upload className="size-6 text-muted-fg" aria-hidden />
          <span className="text-sm font-medium text-fg">{label}</span>
          <span className="text-xs text-muted-fg">
            Drop files here or click to choose. Accepted: {kinds.map((k) => KIND_LABEL[k]).join(", ")}
            {maxBytes
              ? ` (${kinds
                  .filter((k) => maxBytes[k])
                  .map((k) => `${KIND_LABEL[k]} up to ${formatBytes(maxBytes[k]!)}`)
                  .join(", ")})`
              : ""}
            .
          </span>
          {input}
        </label>
      ) : (
        <label
          htmlFor={inputId}
          {...dragProps}
          className={cn(
            "inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium text-fg hover:bg-surface-2 focus-within:ring-2 focus-within:ring-ring",
            dragging && "border-primary bg-primary/5",
          )}
        >
          <Upload className="size-4" aria-hidden />
          {label}
          {input}
        </label>
      )}
      {items.length > 0 ? (
        <ul className="space-y-2 text-sm" aria-live="polite" data-testid="upload-list">
          {items.map((i) => (
            <li key={i.key} className="rounded-md border border-border bg-surface px-3 py-2" data-state={i.state}>
              <div className="flex items-center gap-2">
                {i.state === "uploading" || i.state === "processing" ? (
                  <Loader2 className="size-4 shrink-0 animate-spin text-muted-fg motion-reduce:animate-none" aria-hidden />
                ) : null}
                {i.state === "ready" ? <CircleCheck className="size-4 shrink-0 text-success" aria-hidden /> : null}
                {i.state === "error" ? <CircleAlert className="size-4 shrink-0 text-danger" aria-hidden /> : null}
                <span className="min-w-0 flex-1 truncate font-medium text-fg">{i.name}</span>
                <span className={cn("shrink-0 text-xs", i.state === "error" ? "text-danger" : i.state === "ready" ? "text-success" : "text-muted-fg")}>
                  {i.state === "uploading"
                    ? `Uploading\u2026 ${Math.round(i.progress * 100)}%`
                    : i.state === "processing"
                      ? "Scanning and processing\u2026"
                      : i.state === "ready"
                        ? "Ready"
                        : "Failed"}
                </span>
                {i.state === "ready" || i.state === "error" ? (
                  <button
                    type="button"
                    className="rounded p-0.5 text-muted-fg hover:bg-muted hover:text-fg"
                    aria-label={`Dismiss ${i.name}`}
                    onClick={() => setItems((cur) => cur.filter((x) => x.key !== i.key))}
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                ) : null}
              </div>
              {i.state === "uploading" ? (
                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label={`Upload progress for ${i.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(i.progress * 100)}
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
                    style={{ width: `${Math.round(i.progress * 100)}%` }}
                  />
                </div>
              ) : null}
              {i.state === "error" && i.message ? <p className="mt-1 text-xs text-danger">{i.message}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
