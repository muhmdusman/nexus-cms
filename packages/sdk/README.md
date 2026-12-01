# @nexus-cms/sdk

Typed client for the NEXUS CMS HTTP API (`/api/v1`). No dependencies; uses the platform `fetch`. Node 22.18+.

- `@nexus-cms/sdk`: client, types, errors and `verifyWebhookSignature` (uses `node:crypto`).
- `@nexus-cms/sdk/client`: client, types and errors only, for browsers and edge runtimes.
- `@nexus-cms/sdk/webhooks`: only `verifyWebhookSignature`.

The full API description is served at `/api/v1/openapi.json`.

## Delivery (anonymous, published content)

```ts
import { createClient, isRedirect } from "@nexus-cms/sdk";

const nexus = createClient({ baseUrl: "https://cms.example.com" });
const blog = nexus.site("acme", "blog");

const site = await blog.info(); // name, description, locale, navigation, footer, theme key, SEO defaults
const { items, pagination } = await blog.entries.list({ type: "post", limit: 10, page: 1 });

const result = await blog.entries.get("hello-world"); // or "docs/install"
if (isRedirect(result)) {
  console.log("moved to", result.redirect.destination, result.redirect.status);
} else {
  console.log(result.entry.title, result.entry.html); // rendered HTML; pass { html: false } to skip it
  console.log(result.media); // public media used by the entry, with variant URLs
  console.log(result.related); // published entries referenced by its relations
}

const image = await blog.media.get(items[0]!.featuredMediaId!);
```

Delivery calls never send the API key, even when the client has one.

## Management (API key)

Create a key under **Developers** in the dashboard. A key belongs to one site and acts as the member who created
it, limited to its scopes (`content:read`, `content:write`, `content:publish`, `media:read`). Keep it on the server.

```ts
const nexus = createClient({ baseUrl: process.env.NEXUS_URL!, apiKey: process.env.NEXUS_API_KEY! });

const types = await nexus.manage.types.list();
const draft = await nexus.manage.entries.create({ typeKey: "post", title: "Hello from the SDK" });
const updated = await nexus.manage.entries.update(draft.id, {
  summary: "Written with @nexus-cms/sdk",
  document: { version: 1, type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi!" }] }] },
  baseUpdatedAt: draft.updatedAt, // 409 conflict if someone else changed it meanwhile
});
const { versionId, path } = await nexus.manage.entries.publish(updated.id);
await nexus.manage.entries.unpublish(updated.id);
await nexus.manage.entries.delete(updated.id); // published entries must be unpublished first

const page = await nexus.manage.entries.list({ status: "draft", type: "post", limit: 50 });
const media = await nexus.manage.media.list({ kind: "image" });
```

`update` is a partial update: omitted properties stay unchanged, `fields` and `seo` are merged into the current
values, and each key in `relations` replaces that relation.

## Errors, timeouts, cancellation

Every failure is a `NexusApiError`:

| property            | meaning                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`            | HTTP status, or `0` for transport failures                                                                                                                                                              |
| `code`              | API error code (`invalid_input`, `unauthorized`, `insufficient_scope`, `not_found`, `conflict`, `slug_taken`, `rate_limited`, ...) or `timeout`, `network_error`, `invalid_response`, `missing_api_key` |
| `details`           | validation messages (may be empty)                                                                                                                                                                      |
| `retryAfterSeconds` | from `Retry-After` on 429                                                                                                                                                                               |

```ts
import { isNexusApiError } from "@nexus-cms/sdk";

try {
  await nexus.manage.entries.update(id, { slug: "taken" });
} catch (e) {
  if (isNexusApiError(e) && e.code === "slug_taken") console.log("choose another slug");
  else throw e;
}
```

Requests time out after 10 seconds (`createClient({ timeoutMs })`, or per call `{ timeoutMs }`). Pass
`{ signal }` to cancel a call; a cancelled call rejects with the signal's `AbortError`.

## Webhooks

Deliveries carry `X-Nexus-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. Verify with the
raw body, before parsing it:

```ts
import { createServer } from "node:http";
import { verifyWebhookSignature, type WebhookPayload } from "@nexus-cms/sdk";

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  if (!verifyWebhookSignature(process.env.NEXUS_WEBHOOK_SECRET!, req.headers["x-nexus-signature"] as string, body)) {
    res.writeHead(401).end();
    return;
  }
  const event = JSON.parse(body.toString("utf8")) as WebhookPayload;
  console.log(event.event, event.data);
  res.writeHead(204).end();
}).listen(8787);
```

Signatures older than 5 minutes are refused (`{ toleranceSeconds }` changes that).

## Development

```
node --test "test/**/*.test.ts"   # tests against a local node:http server
../../node_modules/.bin/tsc -p .   # typecheck
```
