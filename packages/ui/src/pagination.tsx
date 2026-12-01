import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "./cn.ts";
import { buttonVariants } from "./button-variants.ts";

export interface PaginationProps {
  /** Current page, 1-based. */
  page: number;
  pageCount: number;
  hrefForPage: (page: number) => string;
  className?: string;
  /** Pages shown on each side of the current page. Default 1. */
  siblings?: number;
}

export type PageItem = number | "ellipsis";

/** Page numbers to show: first, last, current ± siblings, with ellipses for gaps > 1. */
export function paginationRange(page: number, pageCount: number, siblings = 1): PageItem[] {
  if (pageCount <= 0) return [];
  const current = Math.min(Math.max(1, page), pageCount);
  const set = new Set<number>([1, pageCount]);
  for (let p = current - siblings; p <= current + siblings; p++) if (p >= 1 && p <= pageCount) set.add(p);
  const sorted = [...set].sort((a, b) => a - b);
  const out: PageItem[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev === 2) out.push(p - 1);
    else if (p - prev > 2) out.push("ellipsis");
    out.push(p);
    prev = p;
  }
  return out;
}

/** Link-based pagination. Works without JavaScript. Renders nothing for a single page. */
export function Pagination({ page, pageCount, hrefForPage, className, siblings = 1 }: PaginationProps) {
  if (pageCount <= 1) return null;
  const current = Math.min(Math.max(1, Math.trunc(page)), pageCount);
  const items = paginationRange(current, pageCount, siblings);
  const disabled = cn(buttonVariants("ghost", "sm"), "pointer-events-none opacity-50");

  return (
    <nav aria-label="Pagination" className={cn("flex justify-center", className)}>
      <ul className="flex flex-wrap items-center gap-1">
        <li>
          {current > 1 ? (
            <a href={hrefForPage(current - 1)} rel="prev" className={buttonVariants("ghost", "sm")}>
              <ChevronLeft aria-hidden="true" />
              Previous
            </a>
          ) : (
            <span aria-disabled="true" className={disabled}>
              <ChevronLeft aria-hidden="true" />
              Previous
            </span>
          )}
        </li>
        {items.map((item, i) =>
          item === "ellipsis" ? (
            <li key={`e${i}`} aria-hidden="true" className="px-2 text-muted-fg">
              …
            </li>
          ) : (
            <li key={item}>
              <a
                href={hrefForPage(item)}
                aria-current={item === current ? "page" : undefined}
                aria-label={`Page ${item}`}
                className={buttonVariants(item === current ? "secondary" : "ghost", "sm", "min-w-8")}
              >
                {item}
              </a>
            </li>
          ),
        )}
        <li>
          {current < pageCount ? (
            <a href={hrefForPage(current + 1)} rel="next" className={buttonVariants("ghost", "sm")}>
              Next
              <ChevronRight aria-hidden="true" />
            </a>
          ) : (
            <span aria-disabled="true" className={disabled}>
              Next
              <ChevronRight aria-hidden="true" />
            </span>
          )}
        </li>
      </ul>
    </nav>
  );
}
