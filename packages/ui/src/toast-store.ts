import type { ReactNode } from "react";

export type ToastTone = "neutral" | "success" | "warning" | "danger" | "info";

export interface ToastOptions {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** Milliseconds before auto-dismiss. Default 5000. */
  duration?: number;
}

export interface ToastRecord extends ToastOptions {
  id: string;
  open: boolean;
}

type Listener = () => void;

let toasts: readonly ToastRecord[] = [];
const listeners = new Set<Listener>();
let counter = 0;
const MAX_TOASTS = 5;

function emit(next: readonly ToastRecord[]): void {
  toasts = next;
  for (const l of listeners) l();
}

/** Tiny external store consumed by <Toaster /> through useSyncExternalStore. */
export const toastStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot(): readonly ToastRecord[] {
    return toasts;
  },
  getServerSnapshot(): readonly ToastRecord[] {
    return EMPTY;
  },
  dismiss(id: string): void {
    emit(toasts.map((t) => (t.id === id ? { ...t, open: false } : t)));
  },
  remove(id: string): void {
    emit(toasts.filter((t) => t.id !== id));
  },
  clear(): void {
    emit([]);
  },
};

const EMPTY: readonly ToastRecord[] = [];

/** Shows a toast. Returns its id and a dismiss function. Requires <Toaster /> to be mounted. */
export function toast(options: ToastOptions): { id: string; dismiss: () => void } {
  const id = `nx-toast-${++counter}`;
  emit([...toasts, { ...options, id, open: true }].slice(-MAX_TOASTS));
  return { id, dismiss: () => toastStore.dismiss(id) };
}
