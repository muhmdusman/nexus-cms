import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn.ts";
import { cardClasses, controlClasses, tableClasses } from "./classes.ts";

/** A single shimmering block. Decorative (aria-hidden); wrap groups in a container with a label. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div aria-hidden="true" className={cn("nx-skeleton rounded-md", className)} {...props} />;
}

export interface SkeletonContainerProps {
  /** Screen-reader text. Default "Loading…". */
  label?: string | undefined;
  className?: string | undefined;
  children: ReactNode;
}

/** aria-busy container with an sr-only label; used by every composite skeleton. */
export function SkeletonContainer({ label = "Loading…", className, children }: SkeletonContainerProps) {
  return (
    <div aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

interface Labelled {
  label?: string | undefined;
  className?: string | undefined;
}

function lineWidth(i: number, count: number): string {
  if (i === count - 1 && count > 1) return "w-2/3";
  return i % 3 === 1 ? "w-11/12" : "w-full";
}

function Lines({ lines }: { lines: number }) {
  const count = Math.max(1, Math.trunc(lines));
  return (
    <div className="grid gap-2">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={cn("h-4", lineWidth(i, count))} />
      ))}
    </div>
  );
}

export interface SkeletonTextProps extends Labelled {
  lines?: number;
}

export function SkeletonText({ lines = 3, label, className }: SkeletonTextProps) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={className}>
      <Lines lines={lines} />
    </SkeletonContainer>
  );
}

const avatarSizes = { sm: "size-8", md: "size-10", lg: "size-14" } as const;

export interface SkeletonAvatarProps extends Labelled {
  size?: keyof typeof avatarSizes;
}

export function SkeletonAvatar({ size = "md", label, className }: SkeletonAvatarProps) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={cn("inline-block", className)}>
      <Skeleton className={cn("rounded-full", avatarSizes[size])} />
    </SkeletonContainer>
  );
}

function CardShape({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden="true" className={cardClasses.root}>
      <div className={cardClasses.header}>
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-4 w-3/4" />
      </div>
      <div className={cardClasses.content}>
        <Lines lines={lines} />
      </div>
    </div>
  );
}

export interface SkeletonCardProps extends Labelled {
  lines?: number;
}

/** Same padding, border and radius as Card + CardHeader + CardContent. */
export function SkeletonCard({ lines = 3, label, className }: SkeletonCardProps) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={className}>
      <CardShape lines={lines} />
    </SkeletonContainer>
  );
}

function TableShape({ rows, columns }: { rows: number; columns: number }) {
  const r = Math.max(1, Math.trunc(rows));
  const c = Math.max(1, Math.trunc(columns));
  return (
    <div aria-hidden="true" className={tableClasses.wrapper}>
      <table className={tableClasses.table} role="presentation">
        <thead>
          <tr className="border-b border-border">
            {Array.from({ length: c }, (_, j) => (
              <td key={j} className={tableClasses.head}>
                <Skeleton className="h-4 w-20" />
              </td>
            ))}
          </tr>
        </thead>
        <tbody className="[&_tr:last-child]:border-0">
          {Array.from({ length: r }, (_, i) => (
            <tr key={i} className="h-12 border-b border-border">
              {Array.from({ length: c }, (_, j) => (
                <td key={j} className={tableClasses.cell}>
                  <Skeleton className={cn("h-4", j === 0 ? "w-32" : "w-16")} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface SkeletonTableProps extends Labelled {
  rows?: number;
  columns?: number;
}

/** Same row height (h-12) and cell padding as TableRow/TableCell. */
export function SkeletonTable({ rows = 5, columns = 4, label, className }: SkeletonTableProps) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={className}>
      <TableShape rows={rows} columns={columns} />
    </SkeletonContainer>
  );
}

function HeaderShape() {
  return (
    <div aria-hidden="true" className="mb-6 grid gap-2">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-72 max-w-full" />
    </div>
  );
}

export function SkeletonDashboard({ label, className }: Labelled) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={className}>
      <HeaderShape />
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={cardClasses.root}>
            <div className={cardClasses.header}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-16" />
            </div>
          </div>
        ))}
      </div>
      <div className={cn(cardClasses.root, "mt-6")} aria-hidden="true">
        <TableShape rows={5} columns={4} />
      </div>
    </SkeletonContainer>
  );
}

export function SkeletonEditor({ label, className }: Labelled) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={className}>
      <div aria-hidden="true" className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-4">
          <div className="flex flex-wrap gap-1 rounded-md border border-border p-1">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="size-8" />
            ))}
          </div>
          <Skeleton className="h-10 w-2/3" />
          <Lines lines={8} />
          <Skeleton className="aspect-video w-full" />
          <Lines lines={4} />
        </div>
        <div className="grid content-start gap-4">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className={cn(cardClasses.root, "p-4")}>
              <Skeleton className="mb-3 h-4 w-24" />
              <Skeleton className={cn(controlClasses.height, "w-full")} />
            </div>
          ))}
        </div>
      </div>
    </SkeletonContainer>
  );
}

export function SkeletonArticle({ label, className }: Labelled) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={cn("mx-auto max-w-3xl", className)}>
      <div aria-hidden="true" className="grid gap-6">
        <div className="grid gap-3">
          <Skeleton className="h-10 w-4/5" />
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <Skeleton className="h-4 w-40" />
          </div>
        </div>
        <Skeleton className="aspect-video w-full rounded-lg" />
        <Lines lines={6} />
        <Lines lines={5} />
      </div>
    </SkeletonContainer>
  );
}

const aspects = {
  "1/1": "aspect-square",
  "4/3": "aspect-[4/3]",
  "3/2": "aspect-[3/2]",
  "16/9": "aspect-video",
  "21/9": "aspect-[21/9]",
  "3/4": "aspect-[3/4]",
} as const;

export type SkeletonAspect = keyof typeof aspects;

export interface SkeletonImageProps extends Labelled {
  aspect?: SkeletonAspect;
}

export function SkeletonImage({ aspect = "16/9", label, className }: SkeletonImageProps) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={cn("w-full", className)}>
      <Skeleton className={cn("w-full rounded-lg", aspects[aspect])} />
    </SkeletonContainer>
  );
}

export interface SkeletonFormProps extends Labelled {
  fields?: number;
}

/** Label + control rows with the same height (h-10) as Input/Select, then a button. */
export function SkeletonForm({ fields = 4, label, className }: SkeletonFormProps) {
  const n = Math.max(1, Math.trunc(fields));
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={className}>
      <div aria-hidden="true" className="grid gap-6">
        {Array.from({ length: n }, (_, i) => (
          <div key={i} className="grid gap-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className={cn(controlClasses.height, "w-full")} />
          </div>
        ))}
        <Skeleton className="h-10 w-28" />
      </div>
    </SkeletonContainer>
  );
}

/** Matches Navbar height (h-16) and content width. */
export function SkeletonNavigation({ label, className }: Labelled) {
  return (
    <SkeletonContainer {...(label ? { label } : {})} className={cn("border-b border-border", className)}>
      <div aria-hidden="true" className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Skeleton className="h-6 w-28" />
        <div className="hidden items-center gap-4 md:flex">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-4 w-16" />
          ))}
        </div>
        <Skeleton className="size-10 md:hidden" />
      </div>
    </SkeletonContainer>
  );
}
