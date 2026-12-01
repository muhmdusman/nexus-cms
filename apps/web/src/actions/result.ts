import type { ContentResult } from "@nexus-cms/content";

/** Plain, serializable result returned by server actions to client components. */
export type ActionResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string; details?: string[] };

/** Converts a service result into an ActionResult (error details are user-facing validation messages only). */
export function toResult<T>(r: ContentResult<T>): ActionResult<T> {
  if (r.ok) return { ok: true, value: r.value };
  return { ok: false, code: r.error.code, message: r.error.message, ...(r.error.details ? { details: r.error.details } : {}) };
}

/** Reads a string field from FormData ("" when missing or not a string). */
export const formText = (form: FormData, key: string): string => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};
