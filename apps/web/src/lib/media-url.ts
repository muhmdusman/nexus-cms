import type { VariantRef } from "./render";

/**
 * URL of a processed variant for signed-in members (dashboard, editor, preview). The route checks access for the
 * current user; it never serves originals or quarantined files.
 */
export const dashboardMediaUrl = (assetId: string, variant: string, format?: string): string =>
  `/api/media/${assetId}/${variant}${format && format !== "webp" ? `?format=${encodeURIComponent(format)}` : ""}`;

/** `urlFor` for buildRenderOptions in member-only views. */
export const dashboardUrlFor = (v: VariantRef): string => dashboardMediaUrl(v.assetId, v.variant, v.format);
