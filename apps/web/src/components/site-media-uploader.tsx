"use client";

import { useRouter } from "next/navigation";
import { MediaUploader } from "./media-uploader";

/** Uploader for the media library page: refreshes the server-rendered grid when an image becomes ready. */
export function SiteMediaUploader({ siteId }: { siteId: string }) {
  const router = useRouter();
  return <MediaUploader siteId={siteId} onReady={() => router.refresh()} />;
}
