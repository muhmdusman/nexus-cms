import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { createClient, isNexusApiError, isRedirect, NexusApiError } from "../src/index.ts";

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

type Handler = (req: Seen, res: ServerResponse) => void;

let server: Server;
let baseUrl = "";
let seen: Seen[] = [];
let handler: Handler = (_req, res) => send(res, 200, {});

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

before(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const s: Seen = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      seen.push(s);
      handler(s, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
after(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => {
  seen = [];
  handler = (_req, res) => send(res, 200, {});
});

const KEY = "nxk_abcd1234_" + "x".repeat(43);
const ENTRY = { id: "11111111-1111-4111-8111-111111111111", title: "Hello", status: "draft", updatedAt: "2026-01-01T00:00:00.000Z" };

describe("delivery", () => {
  it("site().info() calls the site endpoint without credentials", async () => {
    handler = (_r, res) => send(res, 200, { site: { siteId: "s", name: "Blog" } });
    const c = createClient({ baseUrl, apiKey: KEY });
    const site = await c.site("acme", "blog").info();
    assert.equal(site.name, "Blog");
    assert.equal(seen[0]!.method, "GET");
    assert.equal(seen[0]!.url, "/api/v1/sites/acme/blog");
    assert.equal(seen[0]!.headers.authorization, undefined, "API key must never be sent to public endpoints");
    assert.equal(seen[0]!.headers.accept, "application/json");
  });

  it("entries.list() encodes filters and pagination, skipping undefined", async () => {
    handler = (_r, res) => send(res, 200, { items: [], pagination: { total: 0, limit: 5, offset: 10, page: 3, pageCount: 1, hasMore: false } });
    const c = createClient({ baseUrl });
    const page = await c.site("acme", "blog").entries.list({ type: "post", relation: "categories", target: ENTRY.id, limit: 5, offset: 10 });
    assert.equal(page.pagination.limit, 5);
    const u = new URL(seen[0]!.url, baseUrl);
    assert.equal(u.pathname, "/api/v1/sites/acme/blog/entries");
    assert.deepEqual(Object.fromEntries(u.searchParams), { type: "post", relation: "categories", target: ENTRY.id, limit: "5", offset: "10" });
  });

  it("entries.get() encodes path segments and html=0", async () => {
    handler = (_r, res) => send(res, 200, { entry: { entryId: "e", title: "Doc" }, related: {}, media: {} });
    const c = createClient({ baseUrl });
    const r = await c.site("acme", "blog").entries.get("/docs/install guide", { html: false });
    assert.equal(seen[0]!.url, "/api/v1/sites/acme/blog/entries/docs/install%20guide?html=0");
    assert.ok(!isRedirect(r));
    if (!isRedirect(r)) assert.equal(r.entry.title, "Doc");
  });

  it("entries.get() returns redirects as data", async () => {
    handler = (_r, res) => send(res, 200, { redirect: { destination: "/new", status: 301 } });
    const r = await createClient({ baseUrl }).site("acme", "blog").entries.get("old");
    assert.ok(isRedirect(r));
    if (isRedirect(r)) assert.deepEqual(r.redirect, { destination: "/new", status: 301 });
    assert.equal(seen[0]!.url, "/api/v1/sites/acme/blog/entries/old");
  });

  it("entries.get('') rejects without a request", async () => {
    await assert.rejects(createClient({ baseUrl }).site("a", "b").entries.get("/"), TypeError);
    assert.equal(seen.length, 0);
  });

  it("media.get() unwraps media", async () => {
    handler = (_r, res) =>
      send(res, 200, { media: { id: "m", variants: [{ variant: "small", format: "webp", width: 1, height: 1, url: "http://x/a.webp" }] } });
    const m = await createClient({ baseUrl }).site("acme", "blog").media.get("m");
    assert.equal(m.variants[0]!.url, "http://x/a.webp");
    assert.equal(seen[0]!.url, "/api/v1/sites/acme/blog/media/m");
  });
});

describe("management", () => {
  it("sends the bearer key and JSON bodies", async () => {
    handler = (r, res) => send(res, r.method === "POST" ? 201 : 200, { entry: { ...ENTRY, ...(r.body ? JSON.parse(r.body) : {}) } });
    const c = createClient({ baseUrl: baseUrl.replace(/\/$/, ""), apiKey: KEY, headers: { "X-Trace": "t1" } });
    const created = await c.manage.entries.create({ typeKey: "post", title: "Hello" });
    assert.equal(created.title, "Hello");
    assert.equal(seen[0]!.method, "POST");
    assert.equal(seen[0]!.url, "/api/v1/manage/entries");
    assert.equal(seen[0]!.headers.authorization, `Bearer ${KEY}`);
    assert.equal(seen[0]!.headers["content-type"], "application/json");
    assert.equal(seen[0]!.headers["x-trace"], "t1");
    assert.deepEqual(JSON.parse(seen[0]!.body), { typeKey: "post", title: "Hello" });

    const updated = await c.manage.entries.update(ENTRY.id, { title: "Hi", baseUpdatedAt: ENTRY.updatedAt });
    assert.equal(updated.title, "Hi");
    assert.equal(seen[1]!.method, "PATCH");
    assert.equal(seen[1]!.url, `/api/v1/manage/entries/${ENTRY.id}`);
  });

  it("covers every management route", async () => {
    handler = (r, res) => {
      if (r.url.endsWith("/publish")) return send(res, 200, { versionId: "v", path: "/hello", entry: ENTRY });
      if (r.method === "DELETE") return send(res, 200, { deleted: true, id: ENTRY.id });
      if (r.url.startsWith("/api/v1/manage/types")) return send(res, 200, { items: [{ key: "post" }] });
      if (r.url.startsWith("/api/v1/manage/media") || r.url.startsWith("/api/v1/manage/entries?") || r.url === "/api/v1/manage/entries")
        return send(res, 200, { items: [], pagination: { total: 0, limit: 20, offset: 0, page: 1, pageCount: 1, hasMore: false } });
      send(res, 200, { entry: ENTRY });
    };
    const c = createClient({ baseUrl, apiKey: KEY });
    await c.manage.entries.list({ status: "draft", type: "post", page: 2, limit: 10 });
    assert.equal((await c.manage.entries.get(ENTRY.id)).id, ENTRY.id);
    const pub = await c.manage.entries.publish(ENTRY.id);
    assert.equal(pub.versionId, "v");
    assert.equal((await c.manage.entries.unpublish(ENTRY.id)).id, ENTRY.id);
    assert.deepEqual(await c.manage.entries.delete(ENTRY.id), { deleted: true, id: ENTRY.id });
    assert.deepEqual(
      (await c.manage.types.list()).map((t) => t.key),
      ["post"],
    );
    await c.manage.media.list({ kind: "image" });
    assert.deepEqual(
      seen.map((s) => `${s.method} ${s.url}`),
      [
        "GET /api/v1/manage/entries?status=draft&type=post&page=2&limit=10",
        `GET /api/v1/manage/entries/${ENTRY.id}`,
        `POST /api/v1/manage/entries/${ENTRY.id}/publish`,
        `POST /api/v1/manage/entries/${ENTRY.id}/unpublish`,
        `DELETE /api/v1/manage/entries/${ENTRY.id}`,
        "GET /api/v1/manage/types",
        "GET /api/v1/manage/media?kind=image",
      ],
    );
    assert.ok(seen.every((s) => s.headers.authorization === `Bearer ${KEY}`));
    assert.ok(seen.filter((s) => s.method !== "PATCH" && !s.body).every((s) => s.headers["content-type"] === undefined));
  });

  it("refuses management calls without an API key", async () => {
    await assert.rejects(createClient({ baseUrl }).manage.types.list(), (e: unknown) => e instanceof NexusApiError && e.code === "missing_api_key");
    assert.equal(seen.length, 0);
  });
});

describe("errors", () => {
  it("maps the error envelope", async () => {
    handler = (_r, res) => send(res, 409, { error: { code: "conflict", message: "Changed elsewhere", details: ["baseUpdatedAt"] } });
    const err = await createClient({ baseUrl, apiKey: KEY })
      .manage.entries.update(ENTRY.id, { title: "x" })
      .catch((e: unknown) => e);
    assert.ok(isNexusApiError(err));
    assert.equal(err.status, 409);
    assert.equal(err.code, "conflict");
    assert.equal(err.message, "Changed elsewhere");
    assert.deepEqual(err.details, ["baseUpdatedAt"]);
    assert.equal(err.method, "PATCH");
  });

  it("maps 401, 403 and 429 with Retry-After", async () => {
    const c = createClient({ baseUrl, apiKey: KEY });
    handler = (_r, res) => send(res, 401, { error: { code: "unauthorized", message: "bad key" } });
    await assert.rejects(c.manage.types.list(), (e: unknown) => isNexusApiError(e) && e.status === 401 && e.code === "unauthorized");
    handler = (_r, res) => send(res, 403, { error: { code: "insufficient_scope", message: "needs content:write" } });
    await assert.rejects(c.manage.entries.create({ typeKey: "post", title: "x" }), (e: unknown) => isNexusApiError(e) && e.code === "insufficient_scope");
    handler = (_r, res) => send(res, 429, { error: { code: "rate_limited", message: "slow down" } }, { "Retry-After": "60" });
    await assert.rejects(c.site("a", "b").info(), (e: unknown) => isNexusApiError(e) && e.status === 429 && e.retryAfterSeconds === 60);
  });

  it("handles non-JSON error and success bodies", async () => {
    const c = createClient({ baseUrl });
    handler = (_r, res) => send(res, 502, "<html>Bad gateway</html>", { "Content-Type": "text/html" });
    await assert.rejects(c.site("a", "b").info(), (e: unknown) => isNexusApiError(e) && e.status === 502 && e.code === "http_error");
    handler = (_r, res) => send(res, 200, "not json", { "Content-Type": "text/plain" });
    await assert.rejects(c.site("a", "b").info(), (e: unknown) => isNexusApiError(e) && e.code === "invalid_response");
  });

  it("times out with code timeout", async () => {
    handler = (_r, res) => setTimeout(() => send(res, 200, { site: {} }), 500);
    await assert.rejects(
      createClient({ baseUrl, timeoutMs: 50 }).site("a", "b").info(),
      (e: unknown) => isNexusApiError(e) && e.code === "timeout" && e.status === 0,
    );
  });

  it("per-call timeout and caller abort", async () => {
    handler = (_r, res) => setTimeout(() => send(res, 200, { site: {} }), 500);
    const c = createClient({ baseUrl });
    await assert.rejects(c.site("a", "b").info({ timeoutMs: 30 }), (e: unknown) => isNexusApiError(e) && e.code === "timeout");
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);
    await assert.rejects(c.site("a", "b").info({ signal: ac.signal }), (e: unknown) => !isNexusApiError(e) && e instanceof Error && e.name === "AbortError");
  });

  it("network errors", async () => {
    const c = createClient({ baseUrl: "http://127.0.0.1:1" });
    await assert.rejects(c.site("a", "b").info(), (e: unknown) => isNexusApiError(e) && e.code === "network_error");
  });

  it("uses a custom fetch", async () => {
    const calls: string[] = [];
    const fake: typeof fetch = async (input) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ items: [{ key: "page" }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const types = await createClient({ baseUrl: "https://cms.example", apiKey: KEY, fetch: fake }).manage.types.list();
    assert.deepEqual(calls, ["https://cms.example/api/v1/manage/types"]);
    assert.equal(types[0]!.key, "page");
  });
});
