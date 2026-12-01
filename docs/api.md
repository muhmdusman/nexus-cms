# HTTP API

The API has two parts under `/api/v1`:

- **Delivery** (`/api/v1/sites/{org}/{site}/...`): published content, anonymous, cacheable, CORS-enabled.
- **Management** (`/api/v1/manage/...`): drafts, editing and publishing, authenticated with an API key.

The machine-readable description is at `GET /api/v1/openapi.json` (OpenAPI 3.1). The route handlers are in `apps/web/src/app/api/v1`, the shared rules in `apps/web/src/server/api.ts`. A TypeScript client is in [`@nexus-cms/sdk`](../packages/sdk/README.md). Design notes: [ADR-0010](adr/0010-api-keys-and-webhooks.md).

## Authentication

Management requests need an API key in the `Authorization` header:

```
Authorization: Bearer nxk_ab12cd34_<43 characters>
```

Create keys at **Website → Developers** (organization admins only). The key is shown once. Each key is tied to one website, so management requests never name a site: the site comes from the key.

| Scope             | Allows                                                                              |
| ----------------- | ----------------------------------------------------------------------------------- |
| `content:read`    | `GET /manage/entries`, `GET /manage/entries/{id}`, `GET /manage/types`              |
| `content:write`   | `POST /manage/entries`, `PATCH /manage/entries/{id}`, `DELETE /manage/entries/{id}` |
| `content:publish` | `POST /manage/entries/{id}/publish`, `POST /manage/entries/{id}/unpublish`          |
| `media:read`      | `GET /manage/media`                                                                 |

Scopes do not imply each other. A request runs with the database permissions of the key's creator, limited to the key's site and scopes. For example, a key created by an author can only publish that author's own entries, even with `content:publish`. See [Authentication](authentication.md#api-keys).

Authentication errors:

| Status | `code`               | When                                                                                                                 | `WWW-Authenticate`                                                  |
| ------ | -------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 401    | `unauthorized`       | No key ("Send an API key as Authorization: Bearer <key>")                                                            | `Bearer realm="nexus"`                                              |
| 401    | `unauthorized`       | Unknown, revoked or expired key, or the creator left the organization ("The API key is invalid, revoked or expired") | `Bearer realm="nexus", error="invalid_token"`                       |
| 403    | `insufficient_scope` | Missing scope ("This API key lacks the <scope> scope")                                                               | `Bearer realm="nexus", error="insufficient_scope", scope="<scope>"` |

Delivery endpoints take no authentication.

## Rate limits

Fixed windows, shared by all web instances with `RATE_LIMIT_DRIVER=postgres`:

| Bucket                               | Limit                                                        |
| ------------------------------------ | ------------------------------------------------------------ |
| Management, per API key              | 600 requests per 60 s                                        |
| Delivery, per client IP              | 300 requests per 60 s (all delivery endpoints together)      |
| Failed authentication, per client IP | 30 per 300 s; after that, failures answer 429 instead of 401 |

Over the limit: `429` with code `rate_limited` ("Too many requests. Try again later.") and `Retry-After` set to the window length in seconds. There are no `X-RateLimit-*` headers. The client IP is the first `X-Forwarded-For` entry, so run the app behind a proxy that sets it.

## CORS and caching

- Delivery responses (including errors) send `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, OPTIONS`, `Access-Control-Allow-Headers: Content-Type`, `Access-Control-Max-Age: 86400`. `OPTIONS` answers `204`.
- Successful delivery responses send `Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300`, so a CDN may cache them for 60 seconds. Errors send `no-store`.
- Management responses send `Cache-Control: no-store` and no CORS headers. Call them from servers, not browsers, and keep keys out of client code.
- Every response sends `X-Content-Type-Options: nosniff`.

## Errors

```json
{
  "error": {
    "code": "invalid_input",
    "message": "Invalid pagination: Use either offset or page, not both",
    "details": ["offset: Use either offset or page, not both"]
  }
}
```

`details` appears only when there is more than the message to say.

| Code                                                  | Status |
| ----------------------------------------------------- | ------ |
| `invalid_input`                                       | 400    |
| `unauthorized`                                        | 401    |
| `forbidden`                                           | 403    |
| `insufficient_scope`                                  | 403    |
| `not_found`                                           | 404    |
| `conflict`, `slug_taken`, `media_not_ready`, `in_use` | 409    |
| `payload_too_large`                                   | 413    |
| `unsupported_media_type`                              | 415    |
| `invalid_document`                                    | 422    |
| `rate_limited`                                        | 429    |
| `internal_error`                                      | 500    |

Request bodies must be JSON (`Content-Type: application/json`, otherwise 415) and at most 2 MiB (otherwise 413). Unknown body fields are rejected. Malformed ids answer 404.

## Pagination

List endpoints accept:

| Parameter | Rules                                    |
| --------- | ---------------------------------------- |
| `limit`   | 1-100, default 20                        |
| `offset`  | 0-1,000,000                              |
| `page`    | 1-100,000; `offset = (page - 1) * limit` |

Use `offset` or `page`, not both. Management lists require `offset` to be a multiple of `limit`. Responses include:

```json
"pagination": { "total": 42, "limit": 20, "offset": 20, "page": 2, "pageCount": 3, "hasMore": true }
```

## Delivery endpoints

`{org}` and `{site}` are the organization and website slugs (case-insensitive). An unknown site answers 404 "Site not found".

### GET /api/v1/sites/{org}/{site}

```sh
curl https://cms.example.com/api/v1/sites/acme/blog
```

```json
{
  "site": {
    "siteId": "6f1c...",
    "name": "Blog",
    "organizationName": "Acme",
    "description": "News from Acme",
    "locale": "en",
    "url": "https://cms.example.com/s/acme/blog",
    "logo": null,
    "navigation": [{ "label": "About", "href": "/about" }],
    "footer": { "text": "", "links": [] },
    "theme": { "key": "default" },
    "postsPerPage": 10,
    "seo": {
      "titleTemplate": "%s | Blog",
      "defaultDescription": "",
      "defaultOgImage": null,
      "noindex": false,
      "organizationName": "",
      "sameAs": []
    }
  }
}
```

### GET /api/v1/sites/{org}/{site}/entries

Published entries, newest first. Query: `type` (content type key), `relation` and `target` (together: entries whose relation field contains the target entry id), plus pagination.

```sh
curl "https://cms.example.com/api/v1/sites/acme/blog/entries?type=post&limit=2"
curl "https://cms.example.com/api/v1/sites/acme/blog/entries?type=post&relation=categories&target=<category-entry-id>"
```

```json
{
  "items": [
    {
      "entryId": "0b9e...",
      "typeKey": "post",
      "title": "Hello world",
      "slug": "hello-world",
      "path": "/hello-world",
      "url": "https://cms.example.com/s/acme/blog/hello-world",
      "summary": "First post",
      "description": null,
      "featuredMediaId": null,
      "publishedAt": "2026-11-29T10:00:00.000Z",
      "updatedAt": "2026-11-29T10:00:00.000Z"
    }
  ],
  "pagination": {
    "total": 1,
    "limit": 2,
    "offset": 0,
    "page": 1,
    "pageCount": 1,
    "hasMore": false
  }
}
```

### GET /api/v1/sites/{org}/{site}/entries/{path}

One published entry by its public path, for example `entries/hello-world` or `entries/category/news`. Query `html=0` leaves out the rendered HTML.

```json
{
  "entry": {
    "entryId": "0b9e...",
    "typeKey": "post",
    "typeName": "Posts",
    "title": "Hello world",
    "slug": "hello-world",
    "path": "/hello-world",
    "url": "https://cms.example.com/s/acme/blog/hello-world",
    "summary": "First post",
    "fields": {},
    "relations": { "categories": ["a3c1..."] },
    "featuredMediaId": "5d2e...",
    "seo": {
      "seoTitle": null,
      "metaDescription": null,
      "canonicalUrl": null,
      "robotsIndex": true,
      "robotsFollow": true,
      "ogImageMediaId": null
    },
    "publishedAt": "2026-11-29T10:00:00.000Z",
    "updatedAt": "2026-11-29T10:00:00.000Z",
    "document": { "version": 1, "type": "doc", "content": [] },
    "html": "<p>...</p>"
  },
  "related": {
    "a3c1...": {
      "entryId": "a3c1...",
      "typeKey": "category",
      "title": "News",
      "path": "/category/news",
      "url": "https://cms.example.com/s/acme/blog/category/news"
    }
  },
  "media": {
    "5d2e...": {
      "id": "5d2e...",
      "kind": "image",
      "filename": "hero.jpg",
      "mimeType": "image/jpeg",
      "sizeBytes": 123456,
      "alt": "Hero",
      "variants": [
        {
          "variant": "medium",
          "format": "webp",
          "width": 960,
          "height": 640,
          "url": "https://cms.example.com/assets/processed/..."
        }
      ]
    }
  }
}
```

- `relations` contains only published targets. `related` describes them.
- `media` contains the public media the entry references, with absolute URLs of their variants. Originals are never included.
- `html` is rendered on request from the stored document by the same renderer as the public site.

If a redirect exists for the path, the response is still `200`, with a redirect object instead of an entry:

```json
{ "redirect": { "destination": "/new-path", "status": 301 } }
```

If nothing is published there: 404 "Nothing is published at this path".

### GET /api/v1/sites/{org}/{site}/media/{assetId}

A public, processed media item (same shape as the `media` values above). Private or unprocessed media answers 404 "Media not found".

## Management endpoints

### GET /api/v1/manage/entries (`content:read`)

Query: `type`, `status` (`active` default, `draft`, `published`, `scheduled`, `archived`, `review`, `all`), `q` (title or slug search, up to 200 characters), `sort` (`updated` default, `created`, `title`, `published`), `dir` (`asc`, `desc`), pagination.

```json
{
  "items": [
    {
      "id": "0b9e...",
      "typeKey": "post",
      "typeName": "Posts",
      "title": "Hello world",
      "slug": "hello-world",
      "path": "/hello-world",
      "status": "published",
      "reviewStatus": "none",
      "updatedAt": "...",
      "publishedAt": "...",
      "scheduledFor": null,
      "author": { "id": "...", "email": "jane@example.com", "name": "Jane" },
      "hasUnpublishedChanges": false
    }
  ],
  "pagination": {
    "total": 1,
    "limit": 20,
    "offset": 0,
    "page": 1,
    "pageCount": 1,
    "hasMore": false
  }
}
```

### POST /api/v1/manage/entries (`content:write`)

```sh
curl -X POST https://cms.example.com/api/v1/manage/entries \
  -H "Authorization: Bearer $NEXUS_API_KEY" -H "Content-Type: application/json" \
  -d '{"typeKey":"post","title":"Hello world","summary":"First post"}'
```

Body: `typeKey` (required), `title` (1-200, required), `slug` (up to 80; generated from the title when absent), `summary` (up to 1000), `document` (a schema v1 document, see [Editor](editor.md#document-schema-v1)), `fields` (values for the type's fields).

Response: `201` with `Location: /api/v1/manage/entries/{id}` and `{ "entry": { ... } }`. The full entry has the list fields plus `siteId`, `orgSlug`, `siteSlug`, `summary`, `document` (null for types without a body), `fields`, `relations` (`{ key: [{ id, title, typeKey, status }] }`), `featuredMediaId`, `seo`, `reviewNote`, `unpublishAt`, `versionCount`, `canEdit`, `canPublish`.

### GET /api/v1/manage/entries/{id} (`content:read`)

`{ "entry": { ... } }`. Entries of other sites answer 404.

### PATCH /api/v1/manage/entries/{id} (`content:write`)

All fields optional: `title`, `slug`, `summary` (string or null), `document`, `fields` (merged into the current values), `relations` (`{ "categories": ["<id>", ...] }`, replaces each key you send), `featuredMediaId` (or null), `seo` (`seoTitle`, `metaDescription`, `focusKeyword`, `canonicalUrl`, `robotsIndex`, `robotsFollow`, `ogImageMediaId`; merged), `baseUpdatedAt`.

Send the `updatedAt` you last read as `baseUpdatedAt` to avoid overwriting someone else's change: if the entry changed since, the answer is `409 conflict`. Without it, the server uses the value it reads at the start of the request.

```sh
curl -X PATCH https://cms.example.com/api/v1/manage/entries/$ID \
  -H "Authorization: Bearer $NEXUS_API_KEY" -H "Content-Type: application/json" \
  -d '{"seo":{"metaDescription":"A short description"},"baseUpdatedAt":"2026-11-29T10:00:00.000Z"}'
```

Other errors: `409 slug_taken`, `422 invalid_document`, `400 invalid_input` (field validation).

### DELETE /api/v1/manage/entries/{id} (`content:write`)

Deletes a draft or archived entry: `{ "deleted": true, "id": "..." }`. Published and scheduled entries answer `409 conflict`; unpublish them first.

### POST /api/v1/manage/entries/{id}/publish (`content:publish`)

Publishes the current draft. Response `{ "versionId": "...", "path": "/hello-world", "entry": { ... } }`. Fails with `409 media_not_ready` while referenced media is processing, or `409` when another entry is live at the same path. Sends the `entry.published` webhook.

### POST /api/v1/manage/entries/{id}/unpublish (`content:publish`)

Takes a published entry offline: `{ "entry": { ... } }`. 404 if it is not published. Sends `entry.unpublished`.

### GET /api/v1/manage/types (`content:read`)

All content types of the site (not paginated):

```json
{
  "items": [
    {
      "id": "...",
      "key": "post",
      "name": "Posts",
      "description": null,
      "urlPrefix": "",
      "hasBody": true,
      "isBuiltin": true,
      "sortOrder": 10,
      "fields": [
        {
          "key": "categories",
          "label": "Categories",
          "type": "reference",
          "to": "category",
          "multiple": true
        }
      ],
      "entryCount": 3
    }
  ]
}
```

### GET /api/v1/manage/media (`media:read`)

Query: `q` (file name, title, alt text), `kind` (`image`, `video`, `document`), `status` (`ready`, `processing`, `failed`), pagination. Items: `id`, `kind`, `status`, `filename`, `title`, `altText`, `mimeType`, `sizeBytes`, `width`, `height`, `durationSeconds`, `rejectionReason`, `isPublic`, `createdAt`.

Uploading through the API is not supported; use the dashboard.

## Other endpoints

| Endpoint                                                                        | Purpose                                                                                    |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /api/v1/openapi.json`                                                      | OpenAPI document                                                                           |
| `GET /api/health`                                                               | `200 {"status":"ok"}` when the database answers, otherwise `503 {"status":"unavailable"}`  |
| `POST /api/uploads`, `POST /api/uploads/{id}/complete`, `GET /api/uploads/{id}` | Dashboard uploads (session cookie and same-origin only), see [Media](media.md#upload-flow) |
| `GET /api/media/{assetId}/{variant}`                                            | Member-only media delivery                                                                 |
| `GET /assets/{key}`                                                             | Public and signed media delivery                                                           |

## Webhooks

Webhooks send a signed `POST` to your URL when something happens on a website. Manage them at **Website → Developers** (needs `webhooks.manage`: organization and site admins). You can create, enable, disable and delete webhooks and view the last 50 deliveries. There is no test delivery and no secret rotation; to rotate, create a new webhook and delete the old one.

### Events

| Event               | Sent when                                                         | `data`                                                                                                    |
| ------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `entry.published`   | An entry is published from the dashboard, the API or a schedule   | `entryId`, `path`, plus `versionId` (dashboard, API), `source: "api"` (API), `scheduled: true` (schedule) |
| `entry.unpublished` | An entry is unpublished from the dashboard, the API or a schedule | `entryId`, `path`, plus `source` or `scheduled` as above                                                  |
| `entry.archived`    | An entry is archived in the dashboard                             | `entryId`, `path`                                                                                         |
| `media.ready`       | The worker finished processing an upload                          | `assetId`, `kind`                                                                                         |
| `media.deleted`     | A file was deleted in the dashboard                               | `assetId`, `filename`                                                                                     |

Deleting an entry through the API archives it without sending `entry.archived`.

### Request

```
POST /your/endpoint HTTP/1.1
Content-Type: application/json
User-Agent: NEXUS-CMS-Webhook/1
X-Nexus-Event: entry.published
X-Nexus-Delivery: 2f6d1c0e-...
X-Nexus-Signature: t=1764410400,v1=5f2a...

{"data":{"entryId":"0b9e...","path":"/hello-world","versionId":"..."},"event":"entry.published","siteId":"6f1c...","occurredAt":"2026-11-29T10:00:00.000Z"}
```

- The body is `{ event, siteId, occurredAt, data }`. Key order is not guaranteed; parse it as JSON.
- `X-Nexus-Delivery` is the same on every retry of one delivery. Use it to ignore duplicates.
- Redirects are not followed: a `3xx` answer counts as a failed attempt. Only a `2xx` answer counts as delivered. The request times out after 10 seconds.

### Signature

`X-Nexus-Signature` is `t=<unix seconds>,v1=<hex>`, where the hex value is HMAC-SHA256 with the webhook secret (the whole `whsec_...` string) as key over `<t>.<raw body>`. Every attempt is signed with a fresh timestamp. Reject requests whose timestamp is more than 5 minutes old.

Verify with the SDK. You need the raw body bytes, not re-serialized JSON:

```ts
import express from "express";
import { verifyWebhookSignature, type WebhookPayload } from "@nexus-cms/sdk/webhooks";

const app = express();

app.post("/nexus-webhook", express.raw({ type: "application/json" }), (req, res) => {
  const ok = verifyWebhookSignature(process.env.NEXUS_WEBHOOK_SECRET!, req.get("x-nexus-signature"), req.body);
  if (!ok) return res.status(400).send("bad signature");
  const event = JSON.parse(req.body.toString("utf8")) as WebhookPayload<{
    entryId: string;
    path: string;
  }>;
  if (event.event === "entry.published") {
    // rebuild or purge event.data.path
  }
  res.sendStatus(204);
});
```

`verifyWebhookSignature(secret, header, body, { toleranceSeconds = 300, now })` accepts a string or `Uint8Array` body and compares in constant time. `@nexus-cms/core` exports the same function with the same argument order.

### Retries and the delivery log

- Each delivery is a job (`webhook.deliver`) with up to 6 attempts. The waits between attempts are about 2, 4, 8, 16 and 32 seconds. A failed delivery is retried only while the worker is running.
- Delivery status: `pending` (waiting or retrying), `succeeded`, `failed`. The log shows the attempt count, the last HTTP status and the error.
- Disabling a webhook stops pending deliveries ("webhook disabled"). Deleting it also deletes its delivery log.

### Address rules

- The URL must be `https://` and must not contain a user name or password.
- When sending, the host is resolved once. If any returned address is not public, the delivery fails permanently ("destination resolves to a private address"). Otherwise the connection goes to the checked address (the first one returned) and no second lookup is made, so a DNS answer that changes between check and request (DNS rebinding) cannot redirect the delivery. TLS still verifies the certificate against the hostname.
- Addresses treated as not public: IPv4 private, loopback, link-local, CGNAT (`100.64.0.0/10`), multicast, reserved, benchmarking and documentation ranges; IPv6 `::`, `::1`, `fc00::/7`, `fe80::/10`, `fec0::/10`, `ff00::/8`, `2002::/16` (6to4) and other addresses whose first group is `0` (IPv4-compatible and similar `::/8` forms). IPv6 addresses that embed an IPv4 address (`::ffff:a.b.c.d`, `::ffff:0:a.b.c.d`, `64:ff9b::/96`, also written in hex) are judged by the embedded IPv4 address. Brackets and zone ids (`%eth0`) are removed before the check, and anything that is not an IP address is refused. The check is `isPrivateAddress` in `packages/content/src/webhooks.ts`.
- If the host cannot be resolved, the attempt counts and the delivery stays `pending` for a retry, or becomes `failed` on the last attempt ("cannot resolve <host>").
- `WEBHOOK_ALLOW_INSECURE=true` allows `http://` and skips the private-address check, for local testing. It is refused in production.

The signing secret is shown once when you create the webhook. It is stored encrypted with `NEXUS_SECRETS_KEY` (AES-256-GCM).

## SDK

```ts
import { createClient, isRedirect } from "@nexus-cms/sdk";

const nexus = createClient({
  baseUrl: "https://cms.example.com",
  apiKey: process.env.NEXUS_API_KEY,
});

// Delivery (no key sent)
const blog = nexus.site("acme", "blog");
const { items } = await blog.entries.list({ type: "post", limit: 10 });
const result = await blog.entries.get("hello-world");
if (isRedirect(result)) console.log("moved to", result.redirect.destination);

// Management
const entry = await nexus.manage.entries.create({
  typeKey: "post",
  title: "Draft from the API",
});
await nexus.manage.entries.publish(entry.id);
```

Errors are thrown as `NexusApiError` with `status`, `code`, `details` and `retryAfterSeconds`. See the [SDK README](../packages/sdk/README.md) and the examples in `examples/sdk-node` (create, update, publish, read, unpublish, delete) and `examples/static-export` (export a site to static files through the delivery API).
