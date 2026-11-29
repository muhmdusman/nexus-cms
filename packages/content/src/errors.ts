import type { ContentError, ContentErrorCode } from "./types.ts";

export type ContentResult<T> = { ok: true; value: T } | { ok: false; error: ContentError };

export function fail(code: ContentErrorCode, message: string, details?: string[]): { ok: false; error: ContentError } {
  return { ok: false, error: details ? { code, message, details } : { code, message } };
}

export function pgCode(e: unknown): string | undefined {
  return typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : undefined;
}

export function pgConstraint(e: unknown): string | undefined {
  return typeof e === "object" && e !== null && "constraint" in e ? String((e as { constraint: unknown }).constraint) : undefined;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
