import type { ErrorCode } from "./types.ts";

export interface NexusApiErrorInit {
  status: number;
  code: ErrorCode | "timeout" | "network_error" | "invalid_response" | "missing_api_key" | (string & {});
  message: string;
  details?: string[];
  retryAfterSeconds?: number;
  method?: string;
  url?: string;
  cause?: unknown;
}

/**
 * An error answered by the API (`status` >= 400 with `{ error: { code, message, details? } }`) or a transport
 * failure (`status` 0 with code `timeout`, `network_error` or `invalid_response`).
 */
export class NexusApiError extends Error {
  readonly status: number;
  readonly code: NexusApiErrorInit["code"];
  readonly details: string[];
  /** Seconds to wait, from `Retry-After` on 429 responses. */
  readonly retryAfterSeconds: number | undefined;
  readonly method: string | undefined;
  readonly url: string | undefined;

  constructor(init: NexusApiErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "NexusApiError";
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? [];
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.method = init.method;
    this.url = init.url;
  }
}

export const isNexusApiError = (e: unknown): e is NexusApiError => e instanceof NexusApiError;
