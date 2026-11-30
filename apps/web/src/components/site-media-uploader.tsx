"use client";

import { useRouter } from "next/navigation";
import type { UploadKind } from "@/lib/upload";
import { MediaUploader } from "./media-uploader";

/** Uploader for server-rendered media lists: refreshes the page whenever a file becomes ready. */
export function SiteMediaUploader({
  siteId,
  kinds = ["image"],
  maxBytes,
  appearance = "button",
  label,
}: {
  siteId: string;
  kinds?: readonly UploadKind[];
  maxBytes?: Partial<Record<UploadKind, number>>;
  appearance?: "button" | "dropzone";
  label?: string;
}) {
  const router = useRouter();
  return (
    <MediaUploader
      siteId={siteId}
      kinds={kinds}
      appearance={appearance}
      label={label ?? (kinds.length > 1 ? "Upload files" : "Upload images")}
      {...(maxBytes ? { maxBytes } : {})}
      onReady={() => router.refresh()}
    />
  );
}
