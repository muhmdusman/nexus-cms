/**
 * Shared size/shape classes. Components and their skeletons both import these
 * so the loading state has the same dimensions as the loaded state.
 */
export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg";

export const cardClasses = {
  root: "rounded-lg border border-border bg-surface text-fg shadow-sm",
  header: "flex flex-col gap-1.5 p-6",
  content: "p-6 pt-0",
  footer: "flex items-center gap-2 p-6 pt-0",
} as const;

export const tableClasses = {
  wrapper: "relative w-full overflow-x-auto",
  table: "w-full caption-bottom border-collapse text-sm",
  row: "h-12 border-b border-border transition-colors hover:bg-surface-2 motion-reduce:transition-none",
  head: "h-11 px-4 text-left align-middle font-medium text-muted-fg",
  cell: "px-4 py-2 align-middle",
} as const;

export const controlClasses = {
  height: "h-10",
  input:
    "flex h-10 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-fg placeholder:text-muted-fg disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-danger",
} as const;
