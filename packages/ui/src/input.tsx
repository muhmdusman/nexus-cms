import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./cn.ts";
import { controlClasses, focusRing } from "./classes.ts";

export type InputProps = ComponentProps<"input">;

export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        controlClasses.input,
        focusRing,
        "file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium",
        className,
      )}
      {...props}
    />
  );
}

export type TextareaProps = ComponentProps<"textarea">;

export function Textarea({ className, rows = 4, ...props }: TextareaProps) {
  return (
    <textarea
      rows={rows}
      className={cn(controlClasses.input, focusRing, "h-auto min-h-20", className)}
      {...props}
    />
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends ComponentProps<"select"> {
  /** Options to render. You can pass `<option>` children instead. */
  options?: readonly SelectOption[];
  /** Adds an empty first option with this text (value ""). */
  placeholder?: string;
}

/** A styled native `<select>`: works without JS and with every assistive technology. */
export function Select({ className, options, placeholder, children, ...props }: SelectProps) {
  return (
    <div className={cn("relative w-full", className)}>
      <select className={cn(controlClasses.input, focusRing, "appearance-none pr-9")} {...props}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options?.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-fg"
      />
    </div>
  );
}
