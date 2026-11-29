"use client";

import type { ComponentProps } from "react";
import { Slot } from "radix-ui";
import { Loader2 } from "lucide-react";
import { buttonVariants, type ButtonSize, type ButtonVariant } from "./button-variants.ts";

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Render the single child element (e.g. a link) with button styles. */
  asChild?: boolean;
  /** Shows a spinner, sets aria-busy and disables the button. */
  loading?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  asChild = false,
  loading = false,
  className,
  disabled,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = buttonVariants(variant, size, className);
  if (asChild) {
    return (
      <Slot.Root
        className={classes}
        {...(loading ? { "aria-busy": true, "aria-disabled": true } : {})}
        {...(disabled ? { "aria-disabled": true } : {})}
        {...(props as ComponentProps<typeof Slot.Root>)}
      >
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type ?? "button"}
      className={classes}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
      {children}
    </button>
  );
}
