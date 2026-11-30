// Unit tests for the pure API helpers. Run: cd apps/web && node --test src/server/api.test.ts
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { ApiPrincipal, ApiScope } from "@nexus-cms/content";
import {
  ApiProblem,
  authorizeManagement,
  bearerToken,
  baseHeaders,
  clientIpFrom,
  ERROR_STATUS,
  handle,
  limitPublic,
  paginationMeta,
  parsePagination,
  problemFrom,
  readJson,
  statusForCode,
  unwrap,
  type ApiDeps,
} from "./api.ts";
import { openApiDocument } from "./openapi.ts";

const sp = (q: string) => new URLSearchParams(q);

describe("status mapping", () => {
  it("maps every content error code", () => {
    assert.equal(ERROR_STATUS.invalid_input, 400);
    assert.equal(ERROR_STATUS.forbidden, 403);
    assert.equal(ERROR_STATUS.not_found, 404);
    assert.equal(ERROR_STATUS.conflict, 409);
    assert.equal(ERROR_STATUS.slug_taken, 409);
    assert.equal(ERROR_STATUS.media_not_ready, 409);
    assert.equal(ERROR_STATUS.invalid_document, 422);
    assert.equal(ERROR_STATUS.unauthorized, 401);
    assert.equal(ERROR_STATUS.insufficient_scope, 403);
    assert.equal(ERROR_STATUS.rate_limited, 429);
    assert.equal(ERROR_STATUS.in_use, 409);
    assert.equal(statusForCode("something_else"), 500);
  });

  it("turns service errors into problems and hides unknown codes", () => {
    const p = problemFrom({ code: "slug_taken", message: "taken", details: ["slug"] });
    assert.equal(p.status, 409);
    assert.deepEqual(p.details, ["slug"]);
    const u = problemFrom({ code: "weird", message: "db exploded at row 5" });
    assert.equal(u.code, "internal_error");
    assert.equal(u.message, "Unexpected error");
    assert.throws(
      () => unwrap({ ok: false, error: { code: "not_found", message: "nope" } }),
      (e: unknown) => e instanceof ApiProblem && e.status === 404,
    );
    assert.equal(unwrap({ ok: true, value: 5 }), 5);
  });
});

describe("pagination", () => {
  it("defaults to limit 20 offset 0", () => {
    assert.deepEqual(parsePagination(sp("")), { limit: 20, offset: 0, page: 1 });
  });
  it("accepts limit 1..100 and rejects outside", () => {
    assert.equal(parsePagination(sp("limit=1")).limit, 1);
    assert.equal(parsePagination(sp("limit=100")).limit, 100);
    for (const bad of ["limit=0", "limit=101", "limit=abc", "limit=2.5", "offset=-1", "page=0"]) {
      assert.throws(
        () => parsePagination(sp(bad)),
        (e: unknown) => e instanceof ApiProblem && e.code === "invalid_input" && e.status === 400,
        bad,
      );
    }
  });
  it("converts page to offset and offset to page", () => {
    assert.deepEqual(parsePagination(sp("limit=10&page=3")), { limit: 10, offset: 20, page: 3 });
    assert.deepEqual(parsePagination(sp("limit=10&offset=25")), { limit: 10, offset: 25, page: 3 });
  });
  it("refuses offset together with page", () => {
    assert.throws(() => parsePagination(sp("offset=10&page=2")), ApiProblem);
  });
  it("requires aligned offsets for page-based services", () => {
    assert.throws(() => parsePagination(sp("limit=10&offset=5"), { pageAligned: true }), ApiProblem);
    assert.equal(parsePagination(sp("limit=10&offset=30"), { pageAligned: true }).page, 4);
  });
  it("ignores empty values", () => {
    assert.deepEqual(parsePagination(sp("limit=&offset=")), { limit: 20, offset: 0, page: 1 });
  });
  it("builds metadata", () => {
    assert.deepEqual(paginationMeta({ limit: 10, offset: 20, page: 3 }, 45), { total: 45, limit: 10, offset: 20, page: 3, pageCount: 5, hasMore: true });
    assert.deepEqual(paginationMeta({ limit: 10, offset: 40, page: 5 }, 45).hasMore, false);
    assert.equal(paginationMeta({ limit: 10, offset: 0, page: 1 }, 0).pageCount, 1);
  });
});

describe("request helpers", () => {
  it("parses client IPs defensively", () => {
    assert.equal(clientIpFrom(new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" })), "203.0.113.5");
    assert.equal(clientIpFrom(new Headers({ "x-real-ip": "2001:DB8::1" })), "2001:db8::1");
    assert.equal(clientIpFrom(new Headers({ "x-forwarded-for": "<script>" })), "unknown");
    assert.equal(clientIpFrom(new Headers()), "unknown");
  });
  it("extracts bearer tokens", () => {
    assert.equal(bearerToken(new Headers({ authorization: "Bearer nxk_abc_def" })), "nxk_abc_def");
    assert.equal(bearerToken(new Headers({ authorization: "bearer   tok " })), "tok");
    assert.equal(bearerToken(new Headers({ authorization: "Basic abc" })), null);
    assert.equal(bearerToken(new Headers({ authorization: "Bearer a b" })), null);
    assert.equal(bearerToken(new Headers()), null);
  });
  it("reads JSON bodies with type and size checks", async () => {
    const req = (body: string, type = "application/json") => new Request("http://x/", { method: "POST", body, headers: { "content-type": type } });
    assert.deepEqual(await readJson(req('{"a":1}')), { a: 1 });
    await assert.rejects(readJson(req("{", "application/json")), (e: unknown) => e instanceof ApiProblem && e.code === "invalid_input");
    await assert.rejects(readJson(req("{}", "text/plain")), (e: unknown) => e instanceof ApiProblem && e.status === 415);
    await assert.rejects(
      readJson(req(JSON.stringify({ a: "x".repeat(100) }), "application/json"), 50),
      (e: unknown) => e instanceof ApiProblem && e.status === 413,
    );
  });
  it("sets cache and CORS headers by kind", () => {
    const pub = baseHeaders("public", true);
    assert.equal(pub["Access-Control-Allow-Origin"], "*");
    assert.match(pub["Cache-Control"]!, /s-maxage=\d+, stale-while-revalidate=\d+/);
    assert.equal(baseHeaders("public", false)["Cache-Control"], "no-store");
    const man = baseHeaders("management", true);
    assert.equal(man["Cache-Control"], "no-store");
    assert.equal(man["Access-Control-Allow-Origin"], undefined);
  });
  it("handle() renders the error envelope and hides unexpected errors", async () => {
    const r1 = await handle("management", async () => {
      throw new ApiProblem("conflict", "changed", ["x"]);
    });
    assert.equal(r1.status, 409);
    assert.deepEqual(await r1.json(), { error: { code: "conflict", message: "changed", details: ["x"] } });
    const logged: unknown[] = [];
    const r2 = await handle(
      "public",
      async () => {
        throw new Error("secret internals");
      },
      (e) => logged.push(e),
    );
    assert.equal(r2.status, 500);
    assert.deepEqual(await r2.json(), { error: { code: "internal_error", message: "Unexpected error" } });
    assert.equal(r2.headers.get("access-control-allow-origin"), "*");
    assert.equal(logged.length, 1);
  });
});

describe("authorizeManagement", () => {
  const principal: ApiPrincipal = { keyId: "k1", siteId: "s1", organizationId: "o1", userId: "u1", scopes: ["content:read"] };
  const deps = (over: Partial<ApiDeps> = {}, hits: string[] = []): ApiDeps => ({
    authenticate: async (t) => (t === "good" ? principal : null),
    hasScope: (p, s: ApiScope) => p.scopes.includes(s),
    allow: async (key) => {
      hits.push(key);
      return true;
    },
    ...over,
  });
  const h = (auth?: string) => new Headers({ ...(auth ? { authorization: auth } : {}), "x-forwarded-for": "198.51.100.7" });

  it("accepts a valid key with the scope and rate limits per key", async () => {
    const hits: string[] = [];
    assert.equal(await authorizeManagement(h("Bearer good"), "content:read", deps({}, hits)), principal);
    assert.deepEqual(hits, ["api:key:k1"]);
  });
  it("401 without or with a bad key, counting failures per IP", async () => {
    const hits: string[] = [];
    await assert.rejects(
      authorizeManagement(h(), "content:read", deps({}, hits)),
      (e: unknown) => e instanceof ApiProblem && e.status === 401 && "WWW-Authenticate" in e.headers,
    );
    await assert.rejects(
      authorizeManagement(h("Bearer bad"), "content:read", deps({}, hits)),
      (e: unknown) => e instanceof ApiProblem && e.code === "unauthorized",
    );
    assert.deepEqual(hits, ["api:authfail:198.51.100.7", "api:authfail:198.51.100.7"]);
  });
  it("429 after too many failures", async () => {
    await assert.rejects(
      authorizeManagement(h("Bearer bad"), "content:read", deps({ allow: async () => false })),
      (e: unknown) => e instanceof ApiProblem && e.status === 429 && e.headers["Retry-After"] !== undefined,
    );
  });
  it("403 insufficient_scope", async () => {
    await assert.rejects(
      authorizeManagement(h("Bearer good"), "content:write", deps()),
      (e: unknown) => e instanceof ApiProblem && e.code === "insufficient_scope" && e.status === 403,
    );
  });
  it("429 when the key is over its limit", async () => {
    await assert.rejects(
      authorizeManagement(h("Bearer good"), "content:read", deps({ allow: async () => false })),
      (e: unknown) => e instanceof ApiProblem && e.code === "rate_limited",
    );
  });
  it("public limit is per IP", async () => {
    const keys: string[] = [];
    await limitPublic(h(), async (k) => (keys.push(k), true));
    assert.deepEqual(keys, ["api:pub:198.51.100.7"]);
    await assert.rejects(
      limitPublic(h(), async () => false),
      (e: unknown) => e instanceof ApiProblem && e.status === 429,
    );
  });
});

describe("openapi document", () => {
  it("documents every route handler under app/api/v1", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../app/api/v1");
    const routes: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          if (!name.startsWith("_")) walk(full);
        } else if (name === "route.ts") {
          const rel = relative(root, dir).replace(/\\/g, "/");
          routes.push(`/api/v1${rel ? `/${rel}` : ""}`.replace(/\[\.\.\.(\w+)\]/g, "{$1}").replace(/\[(\w+)\]/g, "{$1}"));
        }
      }
    };
    walk(root);
    const documented = Object.keys(openApiDocument.paths).sort();
    assert.deepEqual(routes.sort(), documented);
    for (const [path, ops] of Object.entries(openApiDocument.paths)) {
      for (const [method, op] of Object.entries(ops as Record<string, { responses: Record<string, unknown> }>))
        assert.ok(op.responses["200"] || op.responses["201"] || op.responses["204"], `${method} ${path}`);
    }
  });
});
