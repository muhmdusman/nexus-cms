"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@nexus-cms/ui";
import type { ActionResult } from "@/actions/result";

export interface ActionError {
  message: string;
  details?: string[];
}

/**
 * Runs a server action that returns an ActionResult: tracks pending state, keeps the last error, shows a toast
 * and refreshes server components on success.
 */
export function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ActionError | null>(null);

  function run<T>(
    fn: () => Promise<ActionResult<T>>,
    opts: { success?: string; onSuccess?: (value: T) => void; refresh?: boolean; toastError?: boolean } = {},
  ): Promise<ActionResult<T>> {
    return new Promise((resolve) => {
      startTransition(async () => {
        setError(null);
        try {
          const r = await fn();
          // An action that redirected resolves without a result while the router navigates.
          if (!r || typeof r !== "object") {
            resolve({ ok: false, code: "redirect", message: "" });
            return;
          }
          if (r.ok) {
            if (opts.success) toast({ title: opts.success, tone: "success" });
            opts.onSuccess?.(r.value);
            if (opts.refresh !== false) router.refresh();
          } else {
            setError({ message: r.message, ...(r.details ? { details: r.details } : {}) });
            if (opts.toastError !== false) toast({ title: r.message, tone: "danger" });
          }
          resolve(r);
        } catch (e) {
          // A redirect from the action is a navigation in progress, not a failure.
          if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) {
            resolve({ ok: false, code: "redirect", message: "" });
            return;
          }
          const message = "Something went wrong. Try again.";
          setError({ message });
          toast({ title: message, tone: "danger" });
          resolve({ ok: false, code: "error", message });
        }
      });
    });
  }

  return { pending, error, setError, run };
}
