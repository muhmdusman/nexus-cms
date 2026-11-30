/**
 * Shared HTTP helpers for the versioned API (`/api/v1`). This module is deliberately free of server-only
 * imports (container, cookies) so the pure parts can be unit tested with `node --test`; route handlers bind the
 * real dependencies in `app/api/v1/_lib/server.ts`.
 *
 * Conventions:
 * - Errors: `{ error: { code, message, details? } }` with a status from ERROR_STATUS.
 * - Public delivery (anonymous, published content): CORS `*`, short shared cache, rate limited per client IP.
 * - Management (Bearer API key): no CORS, `Cache-Control: no-store`, rate limited per key.
 */
import { z } from "zod";
import type { ApiPrincipal, ApiScope, ContentError, ContentErrorCode } from "@nexus-cms/content";

// ---------------------------------------------------------------------------- errors

export type ApiErrorCode =
  ContentErrorCode | "unauthorized" | "insufficient_scope" | "rate_limited" | "in_use" | "payload_too_large" | "unsupported_media_type" | "internal_error";

/** HTTP status for every error code the API can return. */
export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  invalid_input: 400,
  invalid_document: 422,
  unauthorized: 401,
  forbidden: 403,
  insufficient_scope: 403,
  not_found: 404,
  conflict: 409,
  slug_taken: 409,
  media_not_ready: 409,
  in_use: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  internal_error: 500,
};

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: string[] };
}

/** Thrown inside handlers to stop with an error response. `handle()` turns it into JSON. */
export class ApiProblem extends Error {
  readonly code: ApiErrorCode;
  readonly details: string[] | undefined;
  readonly headers: Record<string, string>;
  constructor(code: ApiErrorCode, message: string, details?: string[], headers: Record<string, string> = {}) {
    super(message);
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
  get status(): number {
    return ERROR_STATUS[this.code];
  }
}

export const statusForCode = (code: string): number => (code in ERROR_STATUS ? ERROR_STATUS[code as ApiErrorCode] : 500);

/** Problem for a failed service result (`@nexus-cms/content` ContentError or `@nexus-cms/media` library errors). */
export function problemFrom(error: ContentError | { code: string; message: string; details?: string[] }): ApiProblem {
  const code: ApiErrorCode = error.code in ERROR_STATUS ? (error.code as ApiErrorCode) : "internal_error";
  return new ApiProblem(code, code === "internal_error" ? "Unexpected error" : error.message, error.details);
}

export function errorBody(code: ApiErrorCode, message: string, details?: string[]): ApiErrorBody {
  return { error: details && details.length ? { code, message, details } : { code, message } };
}

/** Unwraps a service result or throws its error as an ApiProblem. */
export function unwrap<T>(r: { ok: true; value: T } | { ok: false; error: { code: string; message: string; details?: string[] } }): T {
  if (r.ok) return r.value;
  throw problemFrom(r.error);
}

// ---------------------------------------------------------------------------- responses

export type ApiKind = "public" | "management";

/** Shared caches may keep public responses for a minute and serve them stale for five more while revalidating. */
export const PUBLIC_CACHE_CONTROL = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
export const MANAGEMENT_CACHE_CONTROL = "no-store";

export const CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

/** Headers every API response of `kind` carries. Errors are never cached; public errors keep CORS so browsers can read them. */
export function baseHeaders(kind: ApiKind, cacheable: boolean): Record<string, string> {
  const h: Record<string, string> = { "X-Content-Type-Options": "nosniff" };
  if (kind === "public") {
    Object.assign(h, CORS_HEADERS);
    h["Cache-Control"] = cacheable ? PUBLIC_CACHE_CONTROL : "no-store";
  } else {
    h["Cache-Control"] = MANAGEMENT_CACHE_CONTROL;
  }
  return h;
}

export function json(kind: ApiKind, data: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  const status = init.status ?? 200;
  return Response.json(data, { status, headers: { ...baseHeaders(kind, status >= 200 && status < 300), ...init.headers } });
}

export function errorResponse(kind: ApiKind, p: ApiProblem): Response {
  return Response.json(errorBody(p.code, p.message, p.details), { status: p.status, headers: { ...baseHeaders(kind, false), ...p.headers } });
}

/** CORS preflight answer for public GET endpoints. */
export function preflight(): Response {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=86400" } });
}

/**
 * Runs a handler and converts ApiProblem (and unexpected exceptions) into the error envelope. Unexpected errors
 * are logged server-side and reported as a generic 500 without internals.
 */
export async function handle(kind: ApiKind, fn: () => Promise<Response>, log: (e: unknown) => void = (e) => console.error("[api]", e)): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiProblem) return errorResponse(kind, e);
    log(e);
    return errorResponse(kind, new ApiProblem("internal_error", "Unexpected error"));
  }
}

// ---------------------------------------------------------------------------- request parsing

const zodDetails = (e: z.ZodError): string[] => e.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message));

/** Query parameters as a plain object: first value wins, empty values are treated as absent. */
export function queryObject(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of params) if (v !== "" && !(k in out)) out[k] = v;
  return out;
}

/** Validates a value with a Zod schema or throws `invalid_input` with one detail per issue. */
export function parseWith<S extends z.ZodType>(schema: S, value: unknown, message = "Invalid request"): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new ApiProblem("invalid_input", r.error.issues[0]?.message ? `${message}: ${zodDetails(r.error)[0]}` : message, zodDetails(r.error));
  return r.data;
}

export const MAX_LIMIT = 100;
export const DEFAULT_LIMIT = 20;

export const paginationSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
    offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
    page: z.coerce.number().int().min(1).max(100_000).optional(),
  })
  .refine((v) => v.offset === undefined || v.page === undefined, { message: "Use either offset or page, not both", path: ["page"] });

export interface Pagination {
  limit: number;
  offset: number;
  /** 1-based page that contains `offset`. */
  page: number;
}

/**
 * `limit` (1..100, default 20) plus either `offset` (>= 0) or `page` (>= 1, converted to an offset).
 * With `pageAligned`, offsets must be a multiple of limit (services that paginate by page).
 */
export function parsePagination(params: URLSearchParams | Record<string, string>, options: { pageAligned?: boolean } = {}): Pagination {
  const q = params instanceof URLSearchParams ? queryObject(params) : params;
  const v = parseWith(paginationSchema, { limit: q.limit, offset: q.offset, page: q.page }, "Invalid pagination");
  const offset = v.offset ?? ((v.page ?? 1) - 1) * v.limit;
  if (options.pageAligned && offset % v.limit !== 0)
    throw new ApiProblem("invalid_input", "offset must be a multiple of limit", ["offset: must be a multiple of limit"]);
  return { limit: v.limit, offset, page: Math.floor(offset / v.limit) + 1 };
}

export interface PaginationMeta {
  total: number;
  limit: number;
  offset: number;
  page: number;
  pageCount: number;
  hasMore: boolean;
}

export function paginationMeta(p: Pagination, total: number): PaginationMeta {
  return { total, limit: p.limit, offset: p.offset, page: p.page, pageCount: Math.max(1, Math.ceil(total / p.limit)), hasMore: p.offset + p.limit < total };
}

export const MAX_JSON_BYTES = 2 * 1024 * 1024;

/** Reads a JSON object body (Content-Type application/json, at most MAX_JSON_BYTES). */
export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/(?:[\w.+-]+\+)?json\b/i.test(type))
    throw new ApiProblem("unsupported_media_type", "Send a JSON body with Content-Type: application/json");
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new ApiProblem("payload_too_large", `The body may be at most ${maxBytes} bytes`);
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new ApiProblem("payload_too_large", `The body may be at most ${maxBytes} bytes`);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiProblem("invalid_input", "The body is not valid JSON");
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Organization and site slugs in public URLs. Anything else cannot exist and is answered with 404 without a query. */
export const PUBLIC_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62})$/i;

export function requireUuid(value: string, what = "id"): string {
  if (!UUID_RE.test(value)) throw new ApiProblem("not_found", `Unknown ${what}`);
  return value.toLowerCase();
}

// ---------------------------------------------------------------------------- clients and auth

/**
 * Client address for rate limiting: the first X-Forwarded-For entry (set by the trusted reverse proxy), then
 * X-Real-IP. Without a proxy this can be spoofed, which weakens rate limiting but never authentication.
 */
export function clientIpFrom(headers: Headers): string {
  const raw = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "";
  return raw && raw.length <= 64 && /^[0-9a-f.:[\]%a-z-]+$/i.test(raw) ? raw.toLowerCase() : "unknown";
}

/** The token of an `Authorization: Bearer <token>` header, or null. */
export function bearerToken(headers: Headers): string | null {
  const m = /^Bearer[ \t]+([^\s]{1,256})[ \t]*$/i.exec(headers.get("authorization") ?? "");
  return m?.[1] ?? null;
}

export const RATE_LIMITS = {
  /** Per API key. */
  management: { limit: 600, windowSeconds: 60 },
  /** Per client IP, shared by all public endpoints. */
  public: { limit: 300, windowSeconds: 60 },
  /** Failed authentications per client IP. */
  authFailures: { limit: 30, windowSeconds: 300 },
} as const;

export interface ApiDeps {
  authenticate(token: string): Promise<ApiPrincipal | null>;
  hasScope(principal: ApiPrincipal, scope: ApiScope): boolean;
  allow(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}

const rateLimited = (windowSeconds: number) =>
  new ApiProblem("rate_limited", "Too many requests. Try again later.", undefined, { "Retry-After": String(windowSeconds) });

/**
 * Authenticates a management request and checks `scope`. API keys are site-scoped and act as their creator, so
 * database permissions (RLS) of that user still apply on top of the key's scopes.
 */
export async function authorizeManagement(headers: Headers, scope: ApiScope, deps: ApiDeps): Promise<ApiPrincipal> {
  const token = bearerToken(headers);
  const principal = token ? await deps.authenticate(token) : null;
  if (!principal) {
    const f = RATE_LIMITS.authFailures;
    if (!(await deps.allow(`api:authfail:${clientIpFrom(headers)}`, f.limit, f.windowSeconds))) throw rateLimited(f.windowSeconds);
    throw new ApiProblem("unauthorized", token ? "The API key is invalid, revoked or expired" : "Send an API key as Authorization: Bearer <key>", undefined, {
      "WWW-Authenticate": token ? 'Bearer realm="nexus", error="invalid_token"' : 'Bearer realm="nexus"',
    });
  }
  const m = RATE_LIMITS.management;
  if (!(await deps.allow(`api:key:${principal.keyId}`, m.limit, m.windowSeconds))) throw rateLimited(m.windowSeconds);
  if (!deps.hasScope(principal, scope)) {
    throw new ApiProblem("insufficient_scope", `This API key lacks the ${scope} scope`, undefined, {
      "WWW-Authenticate": `Bearer realm="nexus", error="insufficient_scope", scope="${scope}"`,
    });
  }
  return principal;
}

/** Per-IP limit for anonymous delivery endpoints. */
export async function limitPublic(headers: Headers, allow: ApiDeps["allow"]): Promise<void> {
  const p = RATE_LIMITS.public;
  if (!(await allow(`api:pub:${clientIpFrom(headers)}`, p.limit, p.windowSeconds))) throw rateLimited(p.windowSeconds);
}
