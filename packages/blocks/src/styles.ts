/** Shared class strings. Colors come from @nexus-cms/themes variables with fallbacks. */
export function cn(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(" ");
}

export const s = {
  section: "px-4 py-12 sm:px-6 sm:py-16 text-[var(--site-fg,#111827)]",
  container: "mx-auto w-full max-w-[var(--site-content-width,72rem)]",
  heading:
    "[font-family:var(--site-font-heading,inherit)] text-3xl font-bold tracking-tight text-[var(--site-fg,#111827)] sm:text-4xl",
  subheading: "[font-family:var(--site-font-heading,inherit)] text-lg font-semibold text-[var(--site-fg,#111827)]",
  lead: "text-lg text-[var(--site-muted-fg,#4b5563)]",
  muted: "text-[var(--site-muted-fg,#4b5563)]",
  card: "rounded-[var(--site-radius,0.5rem)] border border-[var(--site-border,#e5e7eb)] bg-[var(--site-surface,#f9fafb)]",
  img: "h-auto max-w-full",
  focus:
    "outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-primary,#1d4ed8)] focus-visible:ring-offset-2",
  buttonPrimary:
    "inline-flex min-h-11 items-center justify-center rounded-[var(--site-radius,0.5rem)] bg-[var(--site-primary,#1d4ed8)] px-5 py-2.5 text-base font-semibold text-[var(--site-primary-fg,#ffffff)] hover:opacity-90 motion-reduce:transition-none",
  buttonSecondary:
    "inline-flex min-h-11 items-center justify-center rounded-[var(--site-radius,0.5rem)] border border-[var(--site-border,#e5e7eb)] bg-[var(--site-bg,#ffffff)] px-5 py-2.5 text-base font-semibold text-[var(--site-fg,#111827)] hover:bg-[var(--site-muted,#f3f4f6)]",
  link: "font-medium text-[var(--site-primary,#1d4ed8)] underline-offset-4 hover:underline",
} as const;

export const gridCols: Record<string, string> = {
  "1": "sm:grid-cols-1",
  "2": "sm:grid-cols-2",
  "3": "sm:grid-cols-2 lg:grid-cols-3",
  "4": "sm:grid-cols-2 lg:grid-cols-4",
};
