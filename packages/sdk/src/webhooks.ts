import { createHmac, timingSafeEqual } from "node:crypto";

export interface VerifyOptions {
  /** Maximum age (and clock skew) of the signature timestamp in seconds. Default 300. */
  toleranceSeconds?: number;
  /** Current time in unix seconds (tests). */
  now?: number;
}

/**
 * Verifies the `X-Nexus-Signature` header of a webhook delivery: `t=<unix seconds>,v1=<hex HMAC-SHA256>` over
 * `"<t>.<raw body>"` with the webhook's signing secret (`whsec_...`). Pass the raw request body exactly as
 * received (do not re-serialize parsed JSON). Returns false for malformed, stale or wrong signatures.
 */
export function verifyWebhookSignature(secret: string, header: string | null | undefined, body: string | Uint8Array, options: VerifyOptions = {}): boolean {
  if (!secret || !header) return false;
  let t: number | undefined;
  const given: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = /^\d{1,12}$/.test(v) ? Number(v) : Number.NaN;
    else if (k === "v1" && /^[0-9a-f]{64}$/.test(v)) given.push(v);
  }
  if (t === undefined || !Number.isInteger(t) || given.length === 0) return false;
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (options.toleranceSeconds ?? 300)) return false;
  const payload = typeof body === "string" ? Buffer.from(body, "utf8") : Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  const expected = createHmac("sha256", secret).update(`${t}.`).update(payload).digest();
  return given.some((g) => timingSafeEqual(expected, Buffer.from(g, "hex")));
}

/** Parses a verified webhook body. The payload is `{ event, siteId, occurredAt, data }`. */
export interface WebhookPayload<D = Record<string, unknown>> {
  event: "entry.published" | "entry.unpublished" | "entry.archived" | "media.ready" | "media.deleted" | (string & {});
  siteId: string;
  occurredAt: string;
  data: D;
}
