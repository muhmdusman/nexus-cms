import type { BadgeTone } from "@nexus-cms/ui";

/** Display helpers shared by the media library pages (server-safe, no hooks). */

export function mediaStatus(status: string): { label: string; tone: BadgeTone; pending: boolean } {
  switch (status) {
    case "READY":
      return { label: "Ready", tone: "success", pending: false };
    case "REJECTED":
      return { label: "Rejected", tone: "danger", pending: false };
    case "FAILED":
      return { label: "Failed", tone: "danger", pending: false };
    default:
      return { label: "Processing", tone: "warning", pending: true };
  }
}

export const KIND_LABELS: Record<string, string> = { image: "Image", video: "Video", document: "Document", other: "Other" };

export function formatSize(bytes: number | null): string {
  if (bytes === null) return "\u2014";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

export function formatDuration(seconds: number | null): string | null {
  if (seconds === null) return null;
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export function formatDimensions(width: number | null, height: number | null): string | null {
  return width && height ? `${width} \u00d7 ${height}` : null;
}

export const formatDate = (iso: string): string => new Date(iso).toLocaleDateString("en", { dateStyle: "medium" });
export const formatDateTime = (iso: string): string => new Date(iso).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
