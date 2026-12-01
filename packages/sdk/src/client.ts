import { NexusApiError } from "./errors.ts";
import type {
  ContentType,
  CreateEntryInput,
  Entry,
  EntryListItem,
  EntryListParams,
  MediaItem,
  MediaListParams,
  Page,
  PublicEntryResult,
  PublicMedia,
  PublicListEntry,
  PublicSite,
  PublishedListParams,
  PublishResult,
  RedirectResponse,
  UpdateEntryInput,
} from "./types.ts";

export interface ClientOptions {
  /** Origin of the NEXUS CMS app, e.g. `https://cms.example.com`. */
  baseUrl: string;
  /** Site API key (`nxk_...`). Required for `manage.*`, never sent to delivery endpoints. */
  apiKey?: string;
  /** Custom fetch (tests, proxies, other runtimes). Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds. Default 10 000. */
  timeoutMs?: number;
  /** Extra headers sent with every request. */
  headers?: Record<string, string>;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Overrides the client timeout for this call. */
  timeoutMs?: number;
}

type Query = Record<string, string | number | boolean | undefined>;

export interface SiteClient {
  info(options?: RequestOptions): Promise<PublicSite>;
  entries: {
    list(params?: PublishedListParams, options?: RequestOptions): Promise<Page<PublicListEntry>>;
    /**
     * A published entry by public path (`"hello-world"`, `"/docs/install"`). When the path is a redirect the result
     * is `{ redirect }` (see `isRedirect`). Pass `html: false` to skip rendered HTML.
     */
    get(path: string, params?: { html?: boolean }, options?: RequestOptions): Promise<PublicEntryResult>;
  };
  media: {
    get(assetId: string, options?: RequestOptions): Promise<PublicMedia>;
  };
}

export interface ManagementClient {
  entries: {
    list(params?: EntryListParams, options?: RequestOptions): Promise<Page<EntryListItem>>;
    get(id: string, options?: RequestOptions): Promise<Entry>;
    create(input: CreateEntryInput, options?: RequestOptions): Promise<Entry>;
    update(id: string, input: UpdateEntryInput, options?: RequestOptions): Promise<Entry>;
    delete(id: string, options?: RequestOptions): Promise<{ deleted: true; id: string }>;
    publish(id: string, options?: RequestOptions): Promise<PublishResult>;
    unpublish(id: string, options?: RequestOptions): Promise<Entry>;
  };
  types: {
    list(options?: RequestOptions): Promise<ContentType[]>;
  };
  media: {
    list(params?: MediaListParams, options?: RequestOptions): Promise<Page<MediaItem>>;
  };
}

export interface NexusClient {
  site(org: string, site: string): SiteClient;
  manage: ManagementClient;
}

export const isRedirect = (r: PublicEntryResult): r is RedirectResponse => "redirect" in r;

const seg = (s: string): string => encodeURIComponent(s);

function queryString(q: Query | undefined): string {
  if (!q) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
}

function retryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const n = Number(h);
  if (Number.isFinite(n) && n >= 0) return n;
  const d = Date.parse(h);
  return Number.isNaN(d) ? undefined : Math.max(0, Math.ceil((d - Date.now()) / 1000));
}

/** Creates a typed client for the NEXUS CMS HTTP API. Works in Node 22+, browsers (delivery only) and edge runtimes. */
export function createClient(options: ClientOptions): NexusClient {
  if (!options.baseUrl) throw new TypeError("createClient: baseUrl is required");
  const base = options.baseUrl.replace(/\/+$/, "");
  const doFetch = options.fetch ?? globalThis.fetch;
  if (typeof doFetch !== "function") throw new TypeError("createClient: no fetch implementation available");
  const defaultTimeout = options.timeoutMs ?? 10_000;

  async function request<T>(
    method: string,
    path: string,
    init: { query?: Query; body?: unknown; auth: boolean; options?: RequestOptions | undefined },
  ): Promise<T> {
    const url = `${base}${path}${queryString(init.query)}`;
    const headers: Record<string, string> = { Accept: "application/json", ...options.headers };
    if (init.auth) {
      if (!options.apiKey)
        throw new NexusApiError({ status: 0, code: "missing_api_key", message: "Management calls need an apiKey (createClient({ apiKey }))", method, url });
      headers.Authorization = `Bearer ${options.apiKey}`;
    }
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    const timeout = AbortSignal.timeout(init.options?.timeoutMs ?? defaultTimeout);
    const signal = init.options?.signal ? AbortSignal.any([init.options.signal, timeout]) : timeout;

    let res: Response;
    try {
      res = await doFetch(url, { method, headers, signal, ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}) });
    } catch (e) {
      if (timeout.aborted) throw new NexusApiError({ status: 0, code: "timeout", message: `${method} ${path} timed out`, method, url, cause: e });
      if (init.options?.signal?.aborted) throw e; // caller cancelled: rethrow the AbortError unchanged
      throw new NexusApiError({
        status: 0,
        code: "network_error",
        message: `${method} ${path} failed: ${e instanceof Error ? e.message : String(e)}`,
        method,
        url,
        cause: e,
      });
    }

    let text: string;
    try {
      text = await res.text();
    } catch (e) {
      if (timeout.aborted) throw new NexusApiError({ status: 0, code: "timeout", message: `${method} ${path} timed out`, method, url, cause: e });
      throw new NexusApiError({
        status: res.status,
        code: "network_error",
        message: `Reading the response of ${method} ${path} failed`,
        method,
        url,
        cause: e,
      });
    }
    let data: unknown = undefined;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }

    if (!res.ok) {
      const err = (data as { error?: { code?: unknown; message?: unknown; details?: unknown } } | undefined)?.error;
      const ra = retryAfter(res.headers.get("retry-after"));
      throw new NexusApiError({
        status: res.status,
        code: typeof err?.code === "string" ? err.code : "http_error",
        message: typeof err?.message === "string" ? err.message : `${method} ${path} answered HTTP ${res.status}`,
        ...(Array.isArray(err?.details) ? { details: err.details.filter((d): d is string => typeof d === "string") } : {}),
        ...(ra !== undefined ? { retryAfterSeconds: ra } : {}),
        method,
        url,
      });
    }
    if (data === undefined || data === null || typeof data !== "object") {
      throw new NexusApiError({ status: res.status, code: "invalid_response", message: `${method} ${path} did not answer with a JSON object`, method, url });
    }
    return data as T;
  }

  const get = <T>(path: string, auth: boolean, query?: Query, o?: RequestOptions) => request<T>("GET", path, { auth, ...(query ? { query } : {}), options: o });
  const send = <T>(method: string, path: string, body: unknown, o?: RequestOptions) => request<T>(method, path, { auth: true, body, options: o });

  const site = (org: string, siteSlug: string): SiteClient => {
    const root = `/api/v1/sites/${seg(org)}/${seg(siteSlug)}`;
    return {
      info: async (o) => (await get<{ site: PublicSite }>(root, false, undefined, o)).site,
      entries: {
        list: (params, o) => get<Page<PublicListEntry>>(`${root}/entries`, false, { ...params }, o),
        get: (path, params, o) => {
          const parts = path.split("/").filter(Boolean);
          if (parts.length === 0) return Promise.reject(new TypeError("entries.get: path must not be empty"));
          return get<PublicEntryResult>(`${root}/entries/${parts.map(seg).join("/")}`, false, params?.html === false ? { html: 0 } : undefined, o);
        },
      },
      media: {
        get: async (assetId, o) => (await get<{ media: PublicMedia }>(`${root}/media/${seg(assetId)}`, false, undefined, o)).media,
      },
    };
  };

  const m = "/api/v1/manage";
  const manage: ManagementClient = {
    entries: {
      list: (params, o) => get<Page<EntryListItem>>(`${m}/entries`, true, { ...params }, o),
      get: async (id, o) => (await get<{ entry: Entry }>(`${m}/entries/${seg(id)}`, true, undefined, o)).entry,
      create: async (input, o) => (await send<{ entry: Entry }>("POST", `${m}/entries`, input, o)).entry,
      update: async (id, input, o) => (await send<{ entry: Entry }>("PATCH", `${m}/entries/${seg(id)}`, input, o)).entry,
      delete: (id, o) => request<{ deleted: true; id: string }>("DELETE", `${m}/entries/${seg(id)}`, { auth: true, options: o }),
      publish: (id, o) => request<PublishResult>("POST", `${m}/entries/${seg(id)}/publish`, { auth: true, options: o }),
      unpublish: async (id, o) => (await request<{ entry: Entry }>("POST", `${m}/entries/${seg(id)}/unpublish`, { auth: true, options: o })).entry,
    },
    types: {
      list: async (o) => (await get<{ items: ContentType[] }>(`${m}/types`, true, undefined, o)).items,
    },
    media: {
      list: (params, o) => get<Page<MediaItem>>(`${m}/media`, true, { ...params }, o),
    },
  };

  return { site, manage };
}
