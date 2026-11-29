import { cn } from "./cn.ts";
import { focusRing } from "./classes.ts";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-fg hover:bg-primary/90",
  secondary: "border border-border bg-surface text-fg hover:bg-surface-2",
  ghost: "text-fg hover:bg-muted",
  danger: "bg-danger text-danger-fg hover:bg-danger/90",
  link: "text-primary underline-offset-4 hover:underline",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-10 px-4",
  lg: "h-12 px-6 text-base",
  icon: "size-10",
};

/**
 * Class string for a button. Server-safe (no "use client"), so it can style
 * links: `<a className={buttonVariants("secondary", "sm")} href="/x">`.
 */
export function buttonVariants(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string): string {
  return cn(base, focusRing, variants[variant], variant === "link" ? "h-auto px-0" : sizes[size], className);
}
