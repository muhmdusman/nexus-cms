import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { randomBytes } from "node:crypto";
import { ok, PermanentJobError, signWebhook, type Database, type JobHandler, type JobQueue, type SecretBox } from "@nexus-cms/core";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";

export const WEBHOOK_EVENTS = ["entry.published", "entry.unpublished", "entry.archived", "media.ready", "media.deleted"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export const WEBHOOK_JOB = "webhook.deliver";

export interface WebhookItem {
  id: string;
  name: string;
  url: string;
  events: WebhookEvent[];
  isActive: boolean;
  createdAt: string;
  lastDelivery: { status: string; responseStatus: number | null; at: string } | null;
}

export interface WebhookPolicy {
  /** Allow http:// URLs and private network targets. Only for development and tests. */
  allowInsecure: boolean;
}

function validateUrl(raw: string, policy: WebhookPolicy): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (u.protocol !== "https:" && !(policy.allowInsecure && u.protocol === "http:")) return null;
  return u.toString();
}

export async function listWebhooks(db: Database, userId: string, siteId: string): Promise<ContentResult<{ items: WebhookItem[]; canManage: boolean }>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  return db.asUser(userId, async (tx) => {
    const can = await tx.query<{ ok: boolean }>(`select private.has_permission(organization_id, id, 'webhooks.manage') as ok from public.sites where id = $1`, [
      siteId,
    ]);
    if (!can.rows[0]) return fail("not_found", "Site not found");
    if (!can.rows[0].ok) return ok({ items: [], canManage: false });
    const r = await tx.query<{
      id: string;
      name: string;
      url: string;
      events: WebhookEvent[];
      is_active: boolean;
      created_at: Date;
      d_status: string | null;
      d_code: number | null;
      d_at: Date | null;
    }>(
      `select w.id, w.name, w.url, w.events, w.is_active, w.created_at, d.status as d_status, d.response_status as d_code, d.created_at as d_at
         from public.webhooks w left join lateral (select status, response_status, created_at from public.webhook_deliveries where webhook_id = w.id order by created_at desc limit 1) d on true
        where w.site_id = $1 order by w.created_at desc`,
      [siteId],
    );
    return ok({
      canManage: true,
      items: r.rows.map((w) => ({
        id: w.id,
        name: w.name,
        url: w.url,
        events: w.events,
        isActive: w.is_active,
        createdAt: w.created_at.toISOString(),
        lastDelivery: w.d_status ? { status: w.d_status, responseStatus: w.d_code, at: w.d_at!.toISOString() } : null,
      })),
    });
  });
}

/** Creates a webhook. Returns the signing secret once; it is stored encrypted. */
export async function createWebhook(
  deps: { db: Database; secrets: SecretBox; policy: WebhookPolicy },
  userId: string,
  input: { siteId: string; name: string; url: string; events: string[] },
): Promise<ContentResult<{ id: string; secret: string }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  const url = validateUrl(input.url, deps.policy);
  if (!url)
    return fail(
      "invalid_input",
      deps.policy.allowInsecure ? "Enter a valid http(s) URL without credentials" : "Webhook URLs must use https:// and contain no credentials",
    );
  const events = [...new Set(input.events)].filter((e): e is WebhookEvent => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (events.length === 0) return fail("invalid_input", "Choose at least one event");
  const name = input.name.trim() || "Webhook";
  if (name.length > 120) return fail("invalid_input", "Name must be at most 120 characters");
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  try {
    const r = await deps.db.asUser(userId, (tx) =>
      tx.query<{ id: string }>(
        `insert into public.webhooks (site_id, organization_id, name, url, events, secret_ciphertext, created_by)
         select id, organization_id, $2, $3, $4::text[], $5, $6 from public.sites where id = $1 returning id`,
        [input.siteId, name, url, events, deps.secrets.seal(secret), userId],
      ),
    );
    return r.rows[0] ? ok({ id: r.rows[0].id, secret }) : fail("not_found", "Site not found");
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage webhooks on this site");
    throw e;
  }
}

export async function setWebhookActive(
  db: Database,
  userId: string,
  input: { siteId: string; id: string; active: boolean },
): Promise<ContentResult<{ isActive: boolean }>> {
  if (!UUID_RE.test(input.siteId) || !UUID_RE.test(input.id)) return fail("invalid_input", "invalid id");
  try {
    const r = await db.asUser(userId, (tx) =>
      tx.query(`update public.webhooks set is_active = $3 where id = $1 and site_id = $2`, [input.id, input.siteId, input.active]),
    );
    return r.rowCount === 1 ? ok({ isActive: input.active }) : fail("forbidden", "You cannot manage this webhook");
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage this webhook");
    throw e;
  }
}

export async function deleteWebhook(db: Database, userId: string, input: { siteId: string; id: string }): Promise<ContentResult<{ deleted: true }>> {
  if (!UUID_RE.test(input.siteId) || !UUID_RE.test(input.id)) return fail("invalid_input", "invalid id");
  try {
    const r = await db.asUser(userId, (tx) => tx.query(`delete from public.webhooks where id = $1 and site_id = $2`, [input.id, input.siteId]));
    return r.rowCount === 1 ? ok({ deleted: true as const }) : fail("forbidden", "You cannot manage this webhook");
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage this webhook");
    throw e;
  }
}

export async function listDeliveries(
  db: Database,
  userId: string,
  input: { siteId: string; webhookId: string },
): Promise<
  ContentResult<{ id: string; event: string; status: string; attempts: number; responseStatus: number | null; error: string | null; createdAt: string }[]>
> {
  if (!UUID_RE.test(input.siteId) || !UUID_RE.test(input.webhookId)) return fail("invalid_input", "invalid id");
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; event: string; status: string; attempts: number; response_status: number | null; error: string | null; created_at: Date }>(
      `select id, event, status, attempts, response_status, error, created_at from public.webhook_deliveries where webhook_id = $1 and site_id = $2 order by created_at desc limit 50`,
      [input.webhookId, input.siteId],
    ),
  );
  return ok(
    r.rows.map((d) => ({
      id: d.id,
      event: d.event,
      status: d.status,
      attempts: d.attempts,
      responseStatus: d.response_status,
      error: d.error,
      createdAt: d.created_at.toISOString(),
    })),
  );
}

/**
 * Records one delivery per active webhook subscribed to `event` and queues them. Runs as the service role so
 * events raised by any authorized action reach every subscriber.
 */
export async function emitEvent(
  deps: { db: Database; queue: JobQueue },
  input: { siteId: string; event: WebhookEvent; data: Record<string, unknown> },
): Promise<number> {
  const created = await deps.db.asService((tx) =>
    tx.query<{ id: string }>(
      `insert into public.webhook_deliveries (webhook_id, site_id, organization_id, event, payload)
       select w.id, w.site_id, w.organization_id, $2, $3::jsonb from public.webhooks w where w.site_id = $1 and w.is_active and $2 = any(w.events)
       returning id`,
      [input.siteId, input.event, JSON.stringify({ event: input.event, siteId: input.siteId, occurredAt: new Date().toISOString(), data: input.data })],
    ),
  );
  for (const d of created.rows)
    await deps.queue.enqueue({ name: WEBHOOK_JOB, payload: { deliveryId: d.id }, idempotencyKey: `${WEBHOOK_JOB}:${d.id}`, maxAttempts: 6 });
  return created.rowCount;
}

function isPrivateV4(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number) as [number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

/** The IPv4 address embedded in an IPv4-mapped or -translated IPv6 address (::ffff:a.b.c.d, ::ffff:0:a.b.c.d, 64:ff9b::/96), if any. */
function embeddedV4(v6: string): string | null {
  const m = /^(?:::ffff:(?:0:)?|64:ff9b::)(.+)$/.exec(v6);
  if (!m) return null;
  const rest = m[1]!;
  if (isIP(rest) === 4) return rest;
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
  if (!hex) return null;
  const hi = parseInt(hex[1]!, 16);
  const lo = parseInt(hex[2]!, 16);
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

/** Loopback, private, link-local, multicast and other non-public addresses (IPv4 and IPv6). Exported for tests. */
export function isPrivateAddress(raw: string): boolean {
  const ip = raw
    .replace(/^\[|\]$/g, "")
    .toLowerCase()
    .split("%")[0]!;
  const family = isIP(ip);
  if (family === 4) return isPrivateV4(ip);
  if (family !== 6) return true; // not an address: refuse
  const v4 = embeddedV4(ip);
  if (v4) return isPrivateV4(v4);
  if (ip === "::" || ip === "::1") return true;
  const first = parseInt(ip.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xffc0) === 0xfec0 || // fec0::/10 site-local (deprecated)
    (first & 0xff00) === 0xff00 || // multicast
    first === 0x2002 || // 6to4 can embed any IPv4 address
    first === 0 // ::/8 other reserved forms (IPv4-compatible etc.)
  );
}

/**
 * POSTs to a webhook receiver connecting only to `address` (already validated), so a DNS answer that changes
 * between the check and the request (DNS rebinding) cannot redirect the delivery. TLS still verifies the hostname.
 */
function postPinned(url: URL, address: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const family = isIP(address) === 6 ? 6 : 4;
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send(
      url,
      {
        method: "POST",
        headers: { ...headers, "Content-Length": String(Buffer.byteLength(body)) },
        timeout: timeoutMs,
        lookup: (_host, options, cb) => {
          if ((options as { all?: boolean }).all) (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address, family }]);
          else cb(null, address, family);
        },
      },
      (res) => {
        res.resume(); // the response body is not used; drain it so the socket is released
        res.on("end", () => resolve(res.statusCode ?? 0));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
    req.end(body);
  });
}

/**
 * Worker handler: POSTs the payload with an HMAC signature. Refuses private and loopback targets unless allowed
 * (stops webhooks from being used to reach internal services). Non-2xx responses are retried with backoff.
 */
export function createWebhookDeliveryHandler(deps: {
  db: Database;
  secrets: SecretBox;
  policy: WebhookPolicy;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): JobHandler {
  return async (job) => {
    const id = (job.payload as { deliveryId?: unknown } | null)?.deliveryId;
    if (typeof id !== "string" || !UUID_RE.test(id)) throw new PermanentJobError("webhook.deliver needs a deliveryId");
    const rows = await deps.db.asService((tx) =>
      tx.query<{ url: string; secret_ciphertext: string; payload: unknown; is_active: boolean; status: string }>(
        `select w.url, w.secret_ciphertext, d.payload, w.is_active, d.status from public.webhook_deliveries d join public.webhooks w on w.id = d.webhook_id where d.id = $1`,
        [id],
      ),
    );
    const d = rows.rows[0];
    if (!d || d.status === "succeeded") return;
    const finish = (status: "succeeded" | "failed" | "pending", responseStatus: number | null, error: string | null) =>
      deps.db.asService((tx) =>
        tx.query(
          `update public.webhook_deliveries set status = $2, response_status = $3, error = $4, attempts = attempts + 1, delivered_at = case when $2 = 'succeeded' then now() else delivered_at end where id = $1`,
          [id, status, responseStatus, error?.slice(0, 500) ?? null],
        ),
      );
    if (!d.is_active) {
      await finish("failed", null, "webhook disabled");
      return;
    }
    const url = new URL(d.url);
    const last = job.attempt >= job.maxAttempts;
    if (!deps.policy.allowInsecure && url.protocol !== "https:") {
      await finish("failed", null, "insecure URL");
      throw new PermanentJobError("webhook URL is not https");
    }
    // Resolve once and connect only to the checked address (no second lookup that could answer differently).
    const host = url.hostname.replace(/^\[|\]$/g, "");
    let address: string;
    try {
      const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
      if (!addrs.length) throw new Error("no address");
      if (!deps.policy.allowInsecure && addrs.some((a) => isPrivateAddress(a.address))) {
        await finish("failed", null, "destination resolves to a private address");
        throw new PermanentJobError("webhook destination is a private address");
      }
      address = addrs[0]!.address;
    } catch (e) {
      if (e instanceof PermanentJobError) throw e;
      await finish(last ? "failed" : "pending", null, `cannot resolve ${host}`);
      throw e;
    }
    const body = JSON.stringify(d.payload);
    const signature = signWebhook(deps.secrets.open(d.secret_ciphertext), body, Math.floor(Date.now() / 1000));
    const headers = {
      "Content-Type": "application/json",
      "User-Agent": "NEXUS-CMS-Webhook/1",
      "X-Nexus-Signature": signature,
      "X-Nexus-Delivery": id,
      "X-Nexus-Event": (d.payload as { event?: string }).event ?? "",
    };
    const timeoutMs = deps.timeoutMs ?? 10_000;
    let status: number;
    try {
      // Redirects are never followed (a 3xx counts as a failed delivery).
      status = deps.fetch
        ? (await deps.fetch(url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) })).status
        : await postPinned(url, address, headers, body, timeoutMs);
    } catch (e) {
      await finish(last ? "failed" : "pending", null, e instanceof Error ? e.message : String(e));
      throw e;
    }
    if (status >= 200 && status < 300) {
      await finish("succeeded", status, null);
      return;
    }
    await finish(last ? "failed" : "pending", status, `HTTP ${status}`);
    throw new Error(`webhook receiver answered HTTP ${status}`);
  };
}
