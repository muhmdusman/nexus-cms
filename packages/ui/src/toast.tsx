"use client";

import { useSyncExternalStore } from "react";
import { Toast as ToastPrimitive } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "./cn.ts";
import { focusRing } from "./classes.ts";
import { toastStore, type ToastTone } from "./toast-store.ts";

const tones: Record<ToastTone, string> = {
  neutral: "border-border",
  info: "border-primary/50",
  success: "border-success/60",
  warning: "border-warning/60",
  danger: "border-danger/60",
};

const dots: Record<ToastTone, string> = {
  neutral: "bg-muted-fg",
  info: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

export interface ToasterProps {
  /** Label for the notification region. */
  label?: string;
}

/** Mount once (e.g. in the root layout). Renders toasts created with toast(). */
export function Toaster({ label = "Notifications ({hotkey})" }: ToasterProps) {
  const items = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot, toastStore.getServerSnapshot);
  return (
    <ToastPrimitive.Provider swipeDirection="right" label="Notification">
      {items.map((t) => {
        const tone = t.tone ?? "neutral";
        return (
          <ToastPrimitive.Root
            key={t.id}
            open={t.open}
            duration={t.duration ?? 5000}
            type={tone === "danger" ? "foreground" : "background"}
            onOpenChange={(open) => {
              if (!open) {
                toastStore.dismiss(t.id);
                setTimeout(() => toastStore.remove(t.id), 200);
              }
            }}
            className={cn(
              "relative flex w-full items-start gap-3 rounded-lg border bg-surface p-4 pr-10 text-fg shadow-lg",
              "data-[state=open]:motion-safe:animate-nx-slide-in data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)]",
              tones[tone],
            )}
          >
            <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", dots[tone])} />
            <div className="grid gap-1">
              <ToastPrimitive.Title className="text-sm font-semibold">{t.title}</ToastPrimitive.Title>
              {t.description ? (
                <ToastPrimitive.Description className="text-sm text-muted-fg">{t.description}</ToastPrimitive.Description>
              ) : null}
            </div>
            <ToastPrimitive.Close
              className={cn(
                "absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md text-muted-fg hover:bg-muted hover:text-fg",
                focusRing,
              )}
            >
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Dismiss notification</span>
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        );
      })}
      <ToastPrimitive.Viewport
        label={label}
        className="fixed bottom-0 right-0 z-[100] flex max-h-screen w-full flex-col gap-2 p-4 outline-none sm:max-w-sm"
      />
    </ToastPrimitive.Provider>
  );
}
