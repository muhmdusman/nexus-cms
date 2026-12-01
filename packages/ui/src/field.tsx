// No "use client": useId works in Server Components, and cloning the control
// must happen where the control element is created (server or client).
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { cn } from "./cn.ts";
import { Label } from "./checkbox.tsx";

/** Props Field passes to its control (via cloneElement or the render prop). */
export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  required?: true;
}

export interface FieldProps {
  label: ReactNode;
  /** Control id. Generated when omitted. */
  htmlFor?: string;
  hint?: ReactNode;
  /** Error message; when set the control gets aria-invalid="true". */
  error?: ReactNode;
  required?: boolean;
  className?: string;
  /** A single control element, or a render prop receiving the wiring props. */
  children: ReactElement | ((control: FieldControlProps) => ReactNode);
}

export function Field({ label, htmlFor, hint, error, required, className, children }: FieldProps) {
  const generated = useId();
  const id = htmlFor ?? `field-${generated}`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const controlProps: FieldControlProps = { id };
  if (describedBy) controlProps["aria-describedby"] = describedBy;
  if (error) controlProps["aria-invalid"] = true;
  if (required) controlProps.required = true;

  let control: ReactNode;
  if (typeof children === "function") {
    control = children(controlProps);
  } else if (isValidElement<Record<string, unknown>>(children)) {
    const existing = children.props["aria-describedby"];
    const merged = [typeof existing === "string" ? existing : undefined, describedBy].filter(Boolean).join(" ") || undefined;
    control = cloneElement(children, {
      ...controlProps,
      ...(merged ? { "aria-describedby": merged } : {}),
    });
  } else {
    control = children;
  }

  return (
    <div className={cn("grid gap-2", className)}>
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-0.5 text-danger">
            *
          </span>
        ) : null}
      </Label>
      {control}
      {hint ? (
        <p id={hintId} className="text-sm text-muted-fg">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
