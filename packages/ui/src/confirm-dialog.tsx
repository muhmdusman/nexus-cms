"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTrigger } from "./dialog.tsx";
import { Button, type ButtonProps } from "./button.tsx";

export interface ConfirmDialogProps {
  /** Element that opens the dialog (rendered with asChild), e.g. a Button. */
  trigger: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: ReactNode;
  cancelLabel?: ReactNode;
  /** "danger" for destructive actions (default) or "primary". */
  tone?: "danger" | "primary";
  /** Client callback. The dialog shows a loading state while it runs and closes when it resolves. */
  onConfirm?: () => void | Promise<void>;
  /**
   * Extra props for the confirm button. Use `{ type: "submit", form: "delete-form" }`
   * to submit a form that lives outside the dialog (works with server-action forms).
   */
  confirmButtonProps?: Omit<ButtonProps, "children">;
  /**
   * Form mode: when set, the dialog body is a `<form action={action}>` containing
   * `children` (e.g. hidden inputs) and the confirm button submits it.
   */
  action?: string | ((formData: FormData) => void | Promise<void>);
  /** Form method for string actions. Default "post". */
  method?: "post" | "get";
  children?: ReactNode;
}

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  onConfirm,
  confirmButtonProps,
  action,
  method = "post",
  children,
}: ConfirmDialogProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const variant = tone === "danger" ? "danger" : "primary";

  // Closing is deferred to a macrotask so the browser builds and submits the
  // form (including the submitter) before the button unmounts.
  const closeSoon = () => setTimeout(() => setOpen(false), 0);

  const { onClick: userOnClick, ...restButtonProps } = confirmButtonProps ?? {};

  const footer = (submitsForm: boolean) => (
    <DialogFooter>
      <DialogClose asChild>
        <Button variant="secondary" disabled={pending}>
          {cancelLabel}
        </Button>
      </DialogClose>
      <Button
        variant={variant}
        loading={pending}
        {...(submitsForm ? { type: "submit" as const } : {})}
        {...restButtonProps}
        onClick={async (event) => {
          userOnClick?.(event);
          if (event.defaultPrevented) return;
          if (submitsForm || restButtonProps.type === "submit") {
            if (typeof action !== "function") closeSoon();
            return;
          }
          if (onConfirm) {
            try {
              setPending(true);
              await onConfirm();
              setOpen(false);
            } finally {
              setPending(false);
            }
          } else {
            setOpen(false);
          }
        }}
      >
        {confirmLabel}
      </Button>
    </DialogFooter>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title} {...(description ? { description } : {})} role="alertdialog">
        {action !== undefined ? (
          typeof action === "string" ? (
            <form action={action} method={method} className="grid gap-4">
              {children}
              {footer(true)}
            </form>
          ) : (
            <form
              action={async (formData) => {
                setPending(true);
                try {
                  await action(formData);
                  setOpen(false);
                } finally {
                  setPending(false);
                }
              }}
              className="grid gap-4"
            >
              {children}
              {footer(true)}
            </form>
          )
        ) : (
          <>
            {children}
            {footer(false)}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
