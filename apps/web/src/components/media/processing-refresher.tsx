"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-renders the server component every few seconds while some items are still processing, so they turn ready
 * (or rejected) without a manual reload. Stops after `maxMinutes` and while the tab is hidden.
 */
export function ProcessingRefresher({ active, intervalMs = 4000, maxMinutes = 20 }: { active: boolean; intervalMs?: number; maxMinutes?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const stopAt = Date.now() + maxMinutes * 60_000;
    const t = setInterval(() => {
      if (Date.now() > stopAt) return clearInterval(t);
      if (document.visibilityState === "visible") router.refresh();
    }, intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs, maxMinutes, router]);
  if (!active) return null;
  return (
    <p className="sr-only" role="status">
      Some files are still processing. This page updates automatically.
    </p>
  );
}
