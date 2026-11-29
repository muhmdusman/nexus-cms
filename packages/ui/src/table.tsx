import type { ComponentProps } from "react";
import { cn } from "./cn.ts";
import { tableClasses } from "./classes.ts";

export interface TableProps extends ComponentProps<"table"> {
  /**
   * Accessible name for the horizontal-scroll region. When set, the wrapper
   * becomes a focusable `role="region"` so keyboard users can scroll it.
   */
  scrollLabel?: string;
  wrapperClassName?: string;
}

export function Table({ className, scrollLabel, wrapperClassName, ...props }: TableProps) {
  return (
    <div
      className={cn(tableClasses.wrapper, wrapperClassName)}
      {...(scrollLabel ? { role: "region", "aria-label": scrollLabel, tabIndex: 0 } : {})}
    >
      <table className={cn(tableClasses.table, className)} {...props} />
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("[&_tr]:border-b [&_tr]:hover:bg-transparent", className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

export function TableRow({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn(tableClasses.row, className)} {...props} />;
}

export function TableHead({ className, scope = "col", ...props }: ComponentProps<"th">) {
  return <th scope={scope} className={cn(tableClasses.head, className)} {...props} />;
}

export function TableCell({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn(tableClasses.cell, className)} {...props} />;
}

export function TableCaption({ className, ...props }: ComponentProps<"caption">) {
  return <caption className={cn("mt-4 text-sm text-muted-fg", className)} {...props} />;
}
