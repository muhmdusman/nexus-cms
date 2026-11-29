import { ChevronRight } from "lucide-react";
import { cn } from "./cn.ts";
import { focusRing } from "./classes.ts";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface BreadcrumbsProps {
  items: readonly BreadcrumbItem[];
  className?: string;
}

/** The last item is the current page (aria-current="page"). */
export function Breadcrumbs({ items, className }: BreadcrumbsProps) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-fg">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${i}-${item.label}`} className="inline-flex items-center gap-1.5">
              {last ? (
                item.href ? (
                  <a href={item.href} aria-current="page" className={cn("font-medium text-fg rounded-sm", focusRing)}>
                    {item.label}
                  </a>
                ) : (
                  <span aria-current="page" className="font-medium text-fg">
                    {item.label}
                  </span>
                )
              ) : item.href ? (
                <a href={item.href} className={cn("rounded-sm hover:text-fg hover:underline", focusRing)}>
                  {item.label}
                </a>
              ) : (
                <span>{item.label}</span>
              )}
              {!last ? <ChevronRight aria-hidden="true" className="size-3.5" /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
