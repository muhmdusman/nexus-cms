"use client";

import { LayoutGrid, List, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn, Input, Select, Spinner } from "@nexus-cms/ui";

const KINDS = [
  { value: "", label: "All kinds" },
  { value: "image", label: "Images" },
  { value: "video", label: "Videos" },
  { value: "document", label: "Documents" },
];
const STATUSES = [
  { value: "", label: "Any status" },
  { value: "ready", label: "Ready" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed or rejected" },
];

/** Search, kind and status filters and the grid/list switch. State lives in the URL (shareable, back button works). */
export function MediaToolbar() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [pending, startTransition] = useTransition();
  const first = useRef(true);

  const hrefWith = (patch: Record<string, string | null>): string => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in patch)) next.delete("page");
    const s = next.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  const go = (patch: Record<string, string | null>) => startTransition(() => router.replace(hrefWith(patch), { scroll: false }));

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q.trim()) go({ q: q.trim() || null });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce on input only
  }, [q]);

  const view = params.get("view") === "list" ? "list" : "grid";
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center" role="search" aria-label="Filter media">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-fg" aria-hidden />
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name, title or alt text"
          aria-label="Search media"
          className="pl-9"
          data-testid="media-search"
        />
      </div>
      <div className="flex gap-3">
        <Select
          aria-label="Kind"
          className="sm:w-40"
          value={params.get("kind") ?? ""}
          onChange={(e) => go({ kind: e.target.value || null })}
          options={KINDS}
          data-testid="media-kind-filter"
        />
        <Select
          aria-label="Status"
          className="sm:w-48"
          value={params.get("status") ?? ""}
          onChange={(e) => go({ status: e.target.value || null })}
          options={STATUSES}
          data-testid="media-status-filter"
        />
      </div>
      <div className="flex items-center gap-2">
        {pending ? <Spinner size="sm" label="Updating results" /> : null}
        <div className="inline-flex rounded-md border border-border p-0.5" role="group" aria-label="View">
          {(["grid", "list"] as const).map((v) => {
            const Icon = v === "grid" ? LayoutGrid : List;
            return (
              <Link
                key={v}
                href={hrefWith({ view: v === "grid" ? null : "list", page: params.get("page") })}
                scroll={false}
                aria-current={view === v ? "true" : undefined}
                className={cn("inline-flex size-8 items-center justify-center rounded-sm text-muted-fg hover:text-fg", view === v && "bg-muted text-fg")}
              >
                <Icon className="size-4" aria-hidden />
                <span className="sr-only">{v === "grid" ? "Grid view" : "List view"}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
