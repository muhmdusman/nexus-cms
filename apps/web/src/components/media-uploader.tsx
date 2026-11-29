"use client";

import { Loader2, Upload } from "lucide-react";
import { useId, useState } from "react";
import { ACCEPTED_IMAGE_TYPES, uploadImage, UploadError } from "@/lib/upload";

type Item = { key: string; name: string; state: "uploading" | "processing" | "ready" | "error"; message?: string };

/** Pick one or more images; each goes through upload, malware scan and processing before it reports ready. */
export function MediaUploader({
  siteId,
  onReady,
  multiple = true,
  label = "Upload images",
}: {
  siteId: string;
  onReady?: (asset: { assetId: string; filename: string }) => void;
  multiple?: boolean;
  label?: string;
}) {
  const inputId = useId();
  const [items, setItems] = useState<Item[]>([]);

  const patch = (key: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));

  async function handle(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      const key = `${file.name}-${crypto.randomUUID()}`;
      setItems((cur) => [{ key, name: file.name, state: "uploading" as const }, ...cur].slice(0, 8));
      try {
        const { assetId } = await uploadImage(siteId, file, (phase) => patch(key, { state: phase }));
        patch(key, { state: "ready" });
        onReady?.({ assetId, filename: file.name });
      } catch (e) {
        patch(key, { state: "error", message: e instanceof UploadError || e instanceof Error ? e.message : "Upload failed" });
      }
    }
  }

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-neutral-300 bg-white px-3.5 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-100 focus-within:outline-2 focus-within:outline-brand-500"
      >
        <Upload className="size-4" aria-hidden />
        {label}
        <input
          id={inputId}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          multiple={multiple}
          className="sr-only"
          data-testid="media-file-input"
          onChange={(e) => {
            void handle(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {items.length > 0 ? (
        <ul className="space-y-1 text-sm" aria-live="polite" data-testid="upload-list">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-2" data-state={i.state}>
              {i.state === "uploading" || i.state === "processing" ? <Loader2 className="size-4 animate-spin text-neutral-500" aria-hidden /> : null}
              <span className="truncate font-medium">{i.name}</span>
              <span className={i.state === "error" ? "text-red-700" : i.state === "ready" ? "text-green-700" : "text-neutral-500"}>
                {i.state === "uploading" ? "Uploading\u2026" : i.state === "processing" ? "Scanning and processing\u2026" : i.state === "ready" ? "Ready" : i.message}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
