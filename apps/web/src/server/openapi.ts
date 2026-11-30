/**
 * Hand-written OpenAPI 3.1 description of `/api/v1`. Keep it in step with the route handlers in
 * `app/api/v1/**` and the helpers in `server/api.ts` (error codes, pagination, caching, rate limits).
 */
import { DEFAULT_LIMIT, ERROR_STATUS, MAX_LIMIT, RATE_LIMITS } from "./api.ts";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const nullable = (schema: Record<string, Json>): Json => ({ anyOf: [schema, { type: "null" }] });
const str = { type: "string" };
const dateTime = { type: "string", format: "date-time" };
const uuid = { type: "string", format: "uuid" };
const int = { type: "integer" };
const bool = { type: "boolean" };

const errorResponse = (description: string): Json => ({ description, content: { "application/json": { schema: ref("Error") } } });
const ok = (description: string, schema: Json, headers?: Json): Json => ({
  description,
  content: { "application/json": { schema } },
  ...(headers ? { headers } : {}),
});

const publicErrors = {
  "400": errorResponse("Invalid query parameters (`invalid_input`)"),
  "404": errorResponse("Unknown site, path or media (`not_found`)"),
  "429": { $ref: "#/components/responses/RateLimited" },
  "500": errorResponse("Unexpected error (`internal_error`)"),
};
const managementErrors = {
  "401": { $ref: "#/components/responses/Unauthorized" },
  "403": errorResponse("The key lacks the scope (`insufficient_scope`) or its user lacks permission (`forbidden`)"),
  "429": { $ref: "#/components/responses/RateLimited" },
  "500": errorResponse("Unexpected error (`internal_error`)"),
};
const bodyErrors = {
  "400": errorResponse("Invalid body (`invalid_input`; details list each problem)"),
  "413": errorResponse("Body larger than 2 MiB (`payload_too_large`)"),
  "415": errorResponse("Body is not `application/json` (`unsupported_media_type`)"),
  "422": errorResponse("The document contains content that is not allowed (`invalid_document`)"),
};

const p = (name: string, where: "path" | "query", schema: Json, description: string, required = where === "path"): Json => ({
  name,
  in: where,
  required,
  description,
  schema,
});
const siteParams = [p("org", "path", str, "Organization slug"), p("site", "path", str, "Site slug")];
const paginationParams = [
  p("limit", "query", { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT }, "Page size"),
  p("offset", "query", { type: "integer", minimum: 0 }, "Items to skip. Do not combine with `page`."),
  p("page", "query", { type: "integer", minimum: 1 }, "1-based page (offset = (page - 1) * limit). Do not combine with `offset`."),
];
const managePaginationParams = [
  paginationParams[0]!,
  p("offset", "query", { type: "integer", minimum: 0 }, "Items to skip; must be a multiple of `limit`. Do not combine with `page`."),
  paginationParams[2]!,
];
const entryId = p("id", "path", uuid, "Entry id");
const listOf = (item: string): Json => ({
  type: "object",
  required: ["items", "pagination"],
  properties: { items: { type: "array", items: ref(item) }, pagination: ref("Pagination") },
});
const cacheHeaders: Json = {
  "Cache-Control": { description: "`public, max-age=0, s-maxage=60, stale-while-revalidate=300`", schema: str },
  "Access-Control-Allow-Origin": { schema: { const: "*" } },
};
const preflight: Json = {
  summary: "CORS preflight",
  tags: ["Delivery"],
  security: [],
  parameters: siteParams,
  responses: { "204": { description: "CORS headers for GET" } },
};

const navLink: Json = { type: "object", required: ["label", "href"], properties: { label: str, href: str } };

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "NEXUS CMS API",
    version: "1.0.0",
    description: [
      "Two parts:",
      "- **Delivery** (`/api/v1/sites/{org}/{site}/...`): anonymous, published content only. CORS `*` and a short shared cache " +
        `(\`s-maxage=60, stale-while-revalidate=300\`). Rate limited to ${RATE_LIMITS.public.limit} requests per ${RATE_LIMITS.public.windowSeconds}s per client IP.`,
      "- **Management** (`/api/v1/manage/...`): `Authorization: Bearer nxk_...` API key. Keys belong to one site and act as the member who " +
        "created them, limited to the key's scopes; the database still enforces that member's permissions. The site always comes from the key. " +
        `No CORS (server-to-server), \`Cache-Control: no-store\`. Rate limited to ${RATE_LIMITS.management.limit} requests per ${RATE_LIMITS.management.windowSeconds}s per key; ` +
        `more than ${RATE_LIMITS.authFailures.limit} failed authentications per ${RATE_LIMITS.authFailures.windowSeconds}s from one IP answer 429.`,
      "",
      "Errors always use `{ error: { code, message, details? } }`. Status by code: " +
        Object.entries(ERROR_STATUS)
          .map(([c, s]) => `\`${c}\` ${s}`)
          .join(", ") +
        ".",
      "",
      "Lists take `limit` (1-100, default 20) and either `offset` or `page`, and return `pagination: { total, limit, offset, page, pageCount, hasMore }`.",
      "",
      "Webhooks: publishing and unpublishing through the API emit `entry.published` / `entry.unpublished` deliveries signed with " +
        '`X-Nexus-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`.',
    ].join("\n"),
    license: { name: "Apache-2.0", identifier: "Apache-2.0" },
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Delivery", description: "Anonymous read access to published content" },
    { name: "Management", description: "Content management with an API key" },
    { name: "Meta" },
  ],
  security: [],
  paths: {
    "/api/v1/openapi.json": {
      get: {
        summary: "This document",
        tags: ["Meta"],
        security: [],
        responses: { "200": { description: "OpenAPI 3.1 document", content: { "application/json": { schema: { type: "object" } } } } },
      },
    },
    "/api/v1/sites/{org}/{site}": {
      get: {
        operationId: "getSite",
        summary: "Public site information",
        tags: ["Delivery"],
        security: [],
        parameters: siteParams,
        responses: { "200": ok("The site", { type: "object", required: ["site"], properties: { site: ref("PublicSite") } }, cacheHeaders), ...publicErrors },
      },
      options: preflight,
    },
    "/api/v1/sites/{org}/{site}/entries": {
      get: {
        operationId: "listPublishedEntries",
        summary: "Published entries, newest first",
        tags: ["Delivery"],
        security: [],
        parameters: [
          ...siteParams,
          p("type", "query", str, "Content type key (e.g. `post`, `page`)", false),
          p("relation", "query", str, "Relation field key; requires `target`", false),
          p("target", "query", uuid, "Entry id the relation must contain; requires `relation`", false),
          ...paginationParams,
        ],
        responses: { "200": ok("A page of entries. `total` is 0 when `offset` is past the end.", listOf("PublicListEntry"), cacheHeaders), ...publicErrors },
      },
      options: preflight,
    },
    "/api/v1/sites/{org}/{site}/entries/{path}": {
      get: {
        operationId: "getPublishedEntry",
        summary: "A published entry by path, or a redirect",
        description:
          "`{path}` is the entry's public path without the leading slash: `slug` for root types, `prefix/slug` otherwise (may contain one `/`). " +
          "If a redirect matches instead, the answer is **200** with `{ redirect: { destination, status } }`; clients decide whether to follow it.",
        tags: ["Delivery"],
        security: [],
        parameters: [
          ...siteParams,
          p("path", "path", str, "Public path, e.g. `hello-world` or `docs/install`"),
          p("html", "query", { type: "string", enum: ["0", "1"], default: "1" }, "`0` skips rendering `entry.html`", false),
        ],
        responses: { "200": ok("Entry or redirect", { oneOf: [ref("PublicEntryResponse"), ref("RedirectResponse")] }, cacheHeaders), ...publicErrors },
      },
      options: preflight,
    },
    "/api/v1/sites/{org}/{site}/media/{assetId}": {
      get: {
        operationId: "getPublicMedia",
        summary: "A public media asset with variant URLs",
        description: "Only READY, public assets of the site (assets become public when published content uses them). Originals are never exposed.",
        tags: ["Delivery"],
        security: [],
        parameters: [...siteParams, p("assetId", "path", uuid, "Media asset id")],
        responses: {
          "200": ok("The asset", { type: "object", required: ["media"], properties: { media: ref("PublicMedia") } }, cacheHeaders),
          ...publicErrors,
        },
      },
      options: preflight,
    },
    "/api/v1/manage/entries": {
      get: {
        operationId: "listEntries",
        summary: "Entries of the key's site",
        tags: ["Management"],
        security: [{ apiKey: ["content:read"] }],
        parameters: [
          p("type", "query", str, "Content type key", false),
          p(
            "status",
            "query",
            { type: "string", enum: ["active", "draft", "published", "scheduled", "archived", "review", "all"], default: "active" },
            "`active` = all but archived; `review` = pending review",
            false,
          ),
          p("q", "query", { type: "string", maxLength: 200 }, "Search in title and slug", false),
          p("sort", "query", { type: "string", enum: ["updated", "created", "title", "published"], default: "updated" }, "Sort key", false),
          p("dir", "query", { type: "string", enum: ["asc", "desc"], default: "desc" }, "Sort direction", false),
          ...managePaginationParams,
        ],
        responses: { "200": ok("A page of entries", listOf("EntryListItem")), "400": errorResponse("Invalid query (`invalid_input`)"), ...managementErrors },
      },
      post: {
        operationId: "createEntry",
        summary: "Create a draft",
        tags: ["Management"],
        security: [{ apiKey: ["content:write"] }],
        requestBody: { required: true, content: { "application/json": { schema: ref("CreateEntryInput") } } },
        responses: {
          "201": ok("Created", ref("EntryResponse"), { Location: { schema: str, description: "/api/v1/manage/entries/{id}" } }),
          ...bodyErrors,
          "409": errorResponse("The slug is already used (`slug_taken`)"),
          ...managementErrors,
        },
      },
    },
    "/api/v1/manage/entries/{id}": {
      get: {
        operationId: "getEntry",
        summary: "One entry (working copy)",
        tags: ["Management"],
        security: [{ apiKey: ["content:read"] }],
        parameters: [entryId],
        responses: {
          "200": ok("The entry", ref("EntryResponse")),
          "404": errorResponse("Unknown entry or entry of another site (`not_found`)"),
          "422": errorResponse("Stored document is invalid (`invalid_document`)"),
          ...managementErrors,
        },
      },
      patch: {
        operationId: "updateEntry",
        summary: "Partially update the working copy",
        description:
          "Omitted properties are unchanged. `fields` and `seo` are merged shallowly into the current values; each key in `relations` replaces that relation. " +
          "Send `baseUpdatedAt` (the `updatedAt` you read) to get 409 `conflict` if the entry changed meanwhile.",
        tags: ["Management"],
        security: [{ apiKey: ["content:write"] }],
        parameters: [entryId],
        requestBody: { required: true, content: { "application/json": { schema: ref("UpdateEntryInput") } } },
        responses: {
          "200": ok("The updated entry", ref("EntryResponse")),
          ...bodyErrors,
          "404": errorResponse("Unknown entry (`not_found`)"),
          "409": errorResponse("Changed meanwhile (`conflict`), slug used (`slug_taken`) or media still processing (`media_not_ready`)"),
          ...managementErrors,
        },
      },
      delete: {
        operationId: "deleteEntry",
        summary: "Delete an entry permanently",
        description:
          "Published or scheduled entries answer 409: unpublish first. Drafts are archived, then deleted (restored to draft if the delete is refused). The key's user needs delete permission.",
        tags: ["Management"],
        security: [{ apiKey: ["content:write"] }],
        parameters: [entryId],
        responses: {
          "200": ok("Deleted", { type: "object", required: ["deleted", "id"], properties: { deleted: { const: true }, id: uuid } }),
          "404": errorResponse("Unknown entry (`not_found`)"),
          "409": errorResponse("Entry is published or scheduled (`conflict`)"),
          ...managementErrors,
        },
      },
    },
    "/api/v1/manage/entries/{id}/publish": {
      post: {
        operationId: "publishEntry",
        summary: "Publish the working copy",
        description: "Creates a new published version and emits the `entry.published` webhook event.",
        tags: ["Management"],
        security: [{ apiKey: ["content:publish"] }],
        parameters: [entryId],
        responses: {
          "200": ok("Published", { type: "object", required: ["versionId", "path", "entry"], properties: { versionId: uuid, path: str, entry: ref("Entry") } }),
          "400": errorResponse("Missing title or slug (`invalid_input`)"),
          "404": errorResponse("Unknown entry (`not_found`)"),
          "409": errorResponse("Media still processing (`media_not_ready`)"),
          "422": errorResponse("Invalid document (`invalid_document`)"),
          ...managementErrors,
        },
      },
    },
    "/api/v1/manage/entries/{id}/unpublish": {
      post: {
        operationId: "unpublishEntry",
        summary: "Take a published entry offline",
        description: "Sets the entry back to draft and emits `entry.unpublished`.",
        tags: ["Management"],
        security: [{ apiKey: ["content:publish"] }],
        parameters: [entryId],
        responses: { "200": ok("Unpublished", ref("EntryResponse")), "404": errorResponse("Unknown or not published (`not_found`)"), ...managementErrors },
      },
    },
    "/api/v1/manage/types": {
      get: {
        operationId: "listContentTypes",
        summary: "Content types of the key's site",
        tags: ["Management"],
        security: [{ apiKey: ["content:read"] }],
        responses: {
          "200": ok("All types (not paginated)", { type: "object", required: ["items"], properties: { items: { type: "array", items: ref("ContentType") } } }),
          ...managementErrors,
        },
      },
    },
    "/api/v1/manage/media": {
      get: {
        operationId: "listMedia",
        summary: "Media library of the key's site",
        tags: ["Management"],
        security: [{ apiKey: ["media:read"] }],
        parameters: [
          p("q", "query", { type: "string", maxLength: 200 }, "Search filename, title and alt text", false),
          p("kind", "query", { type: "string", enum: ["image", "video", "document"] }, "Media kind", false),
          p("status", "query", { type: "string", enum: ["ready", "processing", "failed"] }, "Processing status (`failed` includes rejected)", false),
          ...managePaginationParams,
        ],
        responses: { "200": ok("A page of media", listOf("MediaItem")), "400": errorResponse("Invalid query (`invalid_input`)"), ...managementErrors },
      },
    },
  },
  components: {
    securitySchemes: {
      apiKey: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "nxk_<prefix>_<secret>",
        description: "Site API key created under Developers. Scopes: content:read, content:write, content:publish, media:read.",
      },
    },
    responses: {
      Unauthorized: {
        description: "Missing, invalid, revoked or expired key (`unauthorized`)",
        headers: { "WWW-Authenticate": { schema: str } },
        content: { "application/json": { schema: ref("Error") } },
      },
      RateLimited: {
        description: "Too many requests (`rate_limited`)",
        headers: { "Retry-After": { schema: int, description: "Seconds" } },
        content: { "application/json": { schema: ref("Error") } },
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: { code: { type: "string", enum: Object.keys(ERROR_STATUS) }, message: str, details: { type: "array", items: str } },
          },
        },
      },
      Pagination: {
        type: "object",
        required: ["total", "limit", "offset", "page", "pageCount", "hasMore"],
        properties: { total: int, limit: int, offset: int, page: int, pageCount: int, hasMore: bool },
      },
      Document: {
        type: "object",
        description:
          'Editor document (ProseMirror-style JSON): `{ version: 1, type: "doc", content: [...] }`. Validated on write; disallowed content answers 422 `invalid_document`.',
        required: ["version", "type", "content"],
        properties: { version: { const: 1 }, type: { const: "doc" }, content: { type: "array", items: { type: "object" } } },
      },
      PublicVariant: {
        type: "object",
        required: ["variant", "format", "width", "height", "url"],
        properties: { variant: str, format: str, width: nullable(int), height: nullable(int), url: { type: "string", format: "uri" } },
      },
      PublicMedia: {
        type: "object",
        required: ["id", "kind", "filename", "mimeType", "sizeBytes", "alt", "variants"],
        properties: {
          id: uuid,
          kind: str,
          filename: str,
          mimeType: nullable(str),
          sizeBytes: nullable(int),
          alt: nullable(str),
          variants: { type: "array", items: ref("PublicVariant") },
        },
      },
      PublicSite: {
        type: "object",
        required: ["siteId", "name", "organizationName", "description", "locale", "url", "logo", "navigation", "footer", "theme", "postsPerPage", "seo"],
        properties: {
          siteId: uuid,
          name: str,
          organizationName: str,
          description: str,
          locale: str,
          url: { type: "string", format: "uri", description: "Public home page" },
          logo: nullable(ref("PublicMedia")),
          navigation: { type: "array", items: navLink },
          footer: { type: "object", required: ["text", "links"], properties: { text: str, links: { type: "array", items: navLink } } },
          theme: { type: "object", required: ["key"], properties: { key: str } },
          postsPerPage: int,
          seo: {
            type: "object",
            required: ["titleTemplate", "defaultDescription", "defaultOgImage", "noindex", "organizationName", "sameAs"],
            properties: {
              titleTemplate: str,
              defaultDescription: str,
              defaultOgImage: nullable(ref("PublicMedia")),
              noindex: bool,
              organizationName: str,
              sameAs: { type: "array", items: str },
            },
          },
        },
      },
      PublicListEntry: {
        type: "object",
        required: ["entryId", "typeKey", "title", "slug", "path", "url", "summary", "description", "featuredMediaId", "publishedAt", "updatedAt"],
        properties: {
          entryId: uuid,
          typeKey: str,
          title: str,
          slug: str,
          path: str,
          url: { type: "string", format: "uri" },
          summary: nullable(str),
          description: nullable(str),
          featuredMediaId: nullable(uuid),
          publishedAt: dateTime,
          updatedAt: dateTime,
        },
      },
      PublicSeo: {
        type: "object",
        required: ["seoTitle", "metaDescription", "canonicalUrl", "robotsIndex", "robotsFollow", "ogImageMediaId"],
        properties: {
          seoTitle: nullable(str),
          metaDescription: nullable(str),
          canonicalUrl: nullable(str),
          robotsIndex: bool,
          robotsFollow: bool,
          ogImageMediaId: nullable(uuid),
        },
      },
      PublicEntry: {
        type: "object",
        required: [
          "entryId",
          "typeKey",
          "typeName",
          "title",
          "slug",
          "path",
          "url",
          "summary",
          "fields",
          "relations",
          "featuredMediaId",
          "seo",
          "publishedAt",
          "updatedAt",
          "document",
        ],
        properties: {
          entryId: uuid,
          typeKey: str,
          typeName: str,
          title: str,
          slug: str,
          path: str,
          url: { type: "string", format: "uri" },
          summary: nullable(str),
          fields: { type: "object", additionalProperties: true },
          relations: { type: "object", additionalProperties: { type: "array", items: uuid }, description: "Published targets only" },
          featuredMediaId: nullable(uuid),
          seo: ref("PublicSeo"),
          publishedAt: dateTime,
          updatedAt: dateTime,
          document: nullable(ref("Document")),
          html: { ...(nullable(str) as Record<string, Json>), description: "Rendered body HTML (absent with `?html=0`, null for types without a body)" },
        },
      },
      PublicEntryResponse: {
        type: "object",
        required: ["entry", "related", "media"],
        properties: {
          entry: ref("PublicEntry"),
          related: {
            type: "object",
            additionalProperties: {
              type: "object",
              required: ["entryId", "typeKey", "title", "path", "url"],
              properties: { entryId: uuid, typeKey: str, title: str, path: str, url: str },
            },
          },
          media: { type: "object", additionalProperties: ref("PublicMedia"), description: "Public media used by the entry, keyed by asset id" },
        },
      },
      RedirectResponse: {
        type: "object",
        required: ["redirect"],
        properties: {
          redirect: {
            type: "object",
            required: ["destination", "status"],
            properties: { destination: str, status: { type: "integer", enum: [301, 302, 307, 308] } },
          },
        },
      },
      Author: nullable({ type: "object", required: ["id", "email", "name"], properties: { id: uuid, email: str, name: nullable(str) } } as Record<
        string,
        Json
      >),
      EntryListItem: {
        type: "object",
        required: [
          "id",
          "typeKey",
          "typeName",
          "title",
          "slug",
          "path",
          "status",
          "reviewStatus",
          "updatedAt",
          "publishedAt",
          "scheduledFor",
          "author",
          "hasUnpublishedChanges",
        ],
        properties: {
          id: uuid,
          typeKey: str,
          typeName: str,
          title: str,
          slug: str,
          path: str,
          status: { type: "string", enum: ["draft", "scheduled", "published", "archived"] },
          reviewStatus: { type: "string", enum: ["none", "pending", "changes_requested"] },
          updatedAt: dateTime,
          publishedAt: nullable(dateTime),
          scheduledFor: nullable(dateTime),
          author: ref("Author"),
          hasUnpublishedChanges: bool,
        },
      },
      Seo: {
        type: "object",
        required: ["seoTitle", "metaDescription", "canonicalUrl", "robotsIndex", "robotsFollow", "ogImageMediaId", "focusKeyword"],
        properties: {
          seoTitle: nullable(str),
          metaDescription: nullable(str),
          canonicalUrl: nullable(str),
          robotsIndex: bool,
          robotsFollow: bool,
          ogImageMediaId: nullable(uuid),
          focusKeyword: nullable(str),
        },
      },
      Entry: {
        allOf: [
          ref("EntryListItem"),
          {
            type: "object",
            required: [
              "siteId",
              "orgSlug",
              "siteSlug",
              "summary",
              "document",
              "fields",
              "relations",
              "featuredMediaId",
              "seo",
              "reviewNote",
              "unpublishAt",
              "versionCount",
              "canEdit",
              "canPublish",
            ],
            properties: {
              siteId: uuid,
              orgSlug: { type: "string", description: "For delivery URLs: /api/v1/sites/{orgSlug}/{siteSlug}" },
              siteSlug: str,
              summary: nullable(str),
              document: nullable(ref("Document")),
              fields: { type: "object", additionalProperties: true },
              relations: {
                type: "object",
                additionalProperties: {
                  type: "array",
                  items: { type: "object", required: ["id", "title", "typeKey", "status"], properties: { id: uuid, title: str, typeKey: str, status: str } },
                },
              },
              featuredMediaId: nullable(uuid),
              seo: ref("Seo"),
              reviewNote: nullable(str),
              unpublishAt: nullable(dateTime),
              versionCount: int,
              canEdit: bool,
              canPublish: bool,
            },
          },
        ],
      },
      EntryResponse: { type: "object", required: ["entry"], properties: { entry: ref("Entry") } },
      CreateEntryInput: {
        type: "object",
        additionalProperties: false,
        required: ["typeKey", "title"],
        properties: {
          typeKey: str,
          title: { type: "string", minLength: 1, maxLength: 200 },
          slug: { type: "string", maxLength: 80, description: "Generated from the title when omitted" },
          summary: { type: "string", maxLength: 1000 },
          document: ref("Document"),
          fields: { type: "object", additionalProperties: true },
        },
      },
      UpdateEntryInput: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string", minLength: 1, maxLength: 200 },
          slug: { type: "string", minLength: 1, maxLength: 80 },
          summary: nullable({ type: "string", maxLength: 1000 }),
          document: ref("Document"),
          fields: { type: "object", additionalProperties: true, description: "Merged into the current fields" },
          relations: { type: "object", additionalProperties: { type: "array", items: uuid }, description: "Each key replaces that relation" },
          featuredMediaId: nullable(uuid),
          seo: {
            type: "object",
            additionalProperties: false,
            description: "Merged into the current SEO fields",
            properties: {
              seoTitle: nullable(str),
              metaDescription: nullable(str),
              canonicalUrl: nullable(str),
              robotsIndex: bool,
              robotsFollow: bool,
              ogImageMediaId: nullable(uuid),
              focusKeyword: nullable(str),
            },
          },
          baseUpdatedAt: { ...dateTime, description: "The `updatedAt` you read; 409 if the entry changed since" },
        },
      },
      FieldDefinition: {
        type: "object",
        required: ["key", "label", "type"],
        properties: {
          key: str,
          label: str,
          type: { type: "string", enum: ["text", "textarea", "number", "boolean", "date", "select", "url", "media", "reference"] },
          required: bool,
          hint: str,
          maxLength: int,
          min: { type: "number" },
          max: { type: "number" },
          options: { type: "array", items: str },
          to: str,
          multiple: bool,
        },
      },
      ContentType: {
        type: "object",
        required: ["id", "key", "name", "description", "urlPrefix", "hasBody", "isBuiltin", "sortOrder", "fields", "entryCount"],
        properties: {
          id: uuid,
          key: str,
          name: str,
          description: nullable(str),
          urlPrefix: str,
          hasBody: bool,
          isBuiltin: bool,
          sortOrder: int,
          fields: { type: "array", items: ref("FieldDefinition") },
          entryCount: int,
        },
      },
      MediaItem: {
        type: "object",
        required: [
          "id",
          "kind",
          "status",
          "filename",
          "title",
          "altText",
          "mimeType",
          "sizeBytes",
          "width",
          "height",
          "durationSeconds",
          "rejectionReason",
          "isPublic",
          "createdAt",
        ],
        properties: {
          id: uuid,
          kind: { type: "string", enum: ["image", "video", "document", "other"] },
          status: str,
          filename: str,
          title: nullable(str),
          altText: nullable(str),
          mimeType: nullable(str),
          sizeBytes: nullable(int),
          width: nullable(int),
          height: nullable(int),
          durationSeconds: nullable({ type: "number" }),
          rejectionReason: nullable(str),
          isPublic: bool,
          createdAt: dateTime,
        },
      },
    },
  },
} satisfies Record<string, Json>;
