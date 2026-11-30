# Architecture

NEXUS is a pnpm monorepo with two applications and fourteen packages. All packages are TypeScript source run directly by Node 22.18+ (type stripping) and transpiled by Next.js for the web app; there is no separate build step for packages. Diagrams are Mermaid and render on GitHub. Decisions are recorded in [docs/adr](adr).

## Processes

```mermaid
flowchart LR
  Browser -->|HTTP| Web[apps/web: Next.js on Node]
  Client[API clients / SDK] -->|/api/v1| Web
  Web -->|SQL with RLS identity| PG[(PostgreSQL)]
  Browser -->|presigned PUT| Q[(Quarantine bucket, private)]
  Web -->|enqueue jobs| PG
  Worker[apps/worker] -->|claim jobs, schedules| PG
  Worker -->|read| Q
  Worker -->|INSTREAM| Clam[ClamAV, optional]
  Worker -->|ffmpeg, Sharp| Worker
  Worker -->|write variants| P[(Processed bucket, private)]
  Web -->|read, serve /assets| P
  Worker -->|signed POST| Hooks[Webhook receivers]
  Web -->|SMTP| Mail[Mail server]
```

- **Web app** (`apps/web`): dashboard, editor, preview, public sites under `/s/<org>/<site>`, `/robots.txt`, the HTTP API, upload endpoints and media delivery. Stateless apart from the per-process cache; run as many instances as you need.
- **Worker** (`apps/worker`): media processing, webhook delivery, scheduled publishing and cleanup. Several workers can run at once; jobs are claimed with leases and schedules with `FOR UPDATE SKIP LOCKED`.
- **PostgreSQL**: all data, the job queue, rate limit counters and sessions.
- **Object storage**: two private buckets (S3 API), or local directories with `STORAGE_DRIVER=local-fs`.

## Packages

| Package                       | Responsibility                                                                                                                                                                                                                                                       | Depends on                     |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `@nexus-cms/core`             | Ports (interfaces), dependency-free adapters (local auth, memory queue/cache/rate limiter, local file storage, local delivery, console email, ClamAV and noop scanners), `JobWorker`, `SecretBox`, webhook signing, contract test suites (`@nexus-cms/core/testing`) | none                           |
| `@nexus-cms/adapter-postgres` | `PgDatabase` (RLS identity per transaction), `PostgresJobQueue`, `PostgresAuthStore`, `PostgresRateLimiter`, migration runner                                                                                                                                        | core, `pg`                     |
| `@nexus-cms/adapter-s3`       | `S3ObjectStorage` for any S3-compatible store, presigned PUT uploads                                                                                                                                                                                                 | core, AWS SDK v3               |
| `@nexus-cms/adapter-smtp`     | `SmtpEmailSender`                                                                                                                                                                                                                                                    | core, nodemailer               |
| `@nexus-cms/adapter-oidc`     | `OidcClient`: discovery, PKCE authorization URL, code exchange, ID token verification                                                                                                                                                                                | jose                           |
| `@nexus-cms/media`            | Upload sessions, type detection, SVG and PDF checks, processing pipeline (Sharp, ffmpeg), media library, cleanup                                                                                                                                                     | core, sharp                    |
| `@nexus-cms/editor`           | Document schema v1 and validator, React renderer, Tiptap extensions (`./tiptap`), Markdown conversion (`./markdown`), embeds, SEO signals                                                                                                                            | Tiptap, lowlight, marked, zod  |
| `@nexus-cms/seo`              | Analyzer, page metadata, JSON-LD builders, sitemap and robots builders, redirect validation                                                                                                                                                                          | none                           |
| `@nexus-cms/themes`           | Theme tokens, overrides, contrast helpers, CSS generation                                                                                                                                                                                                            | none                           |
| `@nexus-cms/ui`               | React components and design tokens for the dashboard and public sites                                                                                                                                                                                                | radix-ui, lucide-react         |
| `@nexus-cms/blocks`           | The 12 typed content blocks: field definitions, Zod schemas, renderers                                                                                                                                                                                               | ui, zod                        |
| `@nexus-cms/content`          | Domain services: organizations, sites, members, content types, entries, workflow, revisions, redirects, reusable blocks, API keys, webhooks, audit log, public reads                                                                                                 | core, editor, seo, themes, zod |
| `@nexus-cms/runtime`          | `loadConfig` (environment validation) and `createContainer` (the composition root that picks adapters)                                                                                                                                                               | core, all adapters, media, zod |
| `@nexus-cms/sdk`              | TypeScript client for the HTTP API and webhook verification                                                                                                                                                                                                          | none                           |

`apps/web` depends on every package (the Postgres, S3 and SMTP adapters through runtime). `apps/worker` depends on runtime, core, content, media and adapter-postgres. See [Packages](packages.md) for exports.

Rules ([ADR-0007](adr/0007-package-boundaries.md), [ADR-0008](adr/0008-provider-independence.md)):

- Business logic depends on ports from `@nexus-cms/core`, never on a provider SDK.
- Provider code lives in `packages/adapter-*` (and in core for dependency-free adapters).
- Only `packages/runtime/src/container.ts` names concrete adapters.

## Ports and adapters

| Port                                     | Adapters                                         | Selected by             |
| ---------------------------------------- | ------------------------------------------------ | ----------------------- |
| `Database`                               | `PgDatabase`                                     | `DATABASE_URL`          |
| `AuthProvider`                           | `LocalAuthProvider` with `PostgresAuthStore`     | `AUTH_DRIVER=local`     |
| `ObjectStorage`                          | `S3ObjectStorage`, `LocalFsStorage`              | `STORAGE_DRIVER`        |
| `JobQueue`                               | `PostgresJobQueue` (`MemoryJobQueue` for tests)  | `QUEUE_DRIVER=postgres` |
| `MalwareScanner`                         | `ClamAvScanner`, `NoopScanner`                   | `SCANNER_DRIVER`        |
| `EmailSender`                            | `SmtpEmailSender`, `ConsoleEmailSender`          | `EMAIL_DRIVER`          |
| `AssetDelivery`                          | `LocalAssetDelivery` (app serves `/assets`)      | `DELIVERY_DRIVER=local` |
| `Cache`                                  | `MemoryCache`                                    | `CACHE_DRIVER=memory`   |
| `RateLimiter`                            | `PostgresRateLimiter`, `MemoryRateLimiter`       | `RATE_LIMIT_DRIVER`     |
| `VideoProcessor` (in `@nexus-cms/media`) | `FfmpegVideoProcessor`, `DisabledVideoProcessor` | `VIDEO_DRIVER`          |

Each port in core has a contract test suite that every adapter must pass. See [Customization](customization.md#writing-an-adapter).

`getContainer()` creates one container per process from `process.env` and keeps it across hot reloads.

## Request flows

### Dashboard requests

Pages are React Server Components. Changes go through server actions in `apps/web/src/actions`, which validate input with Zod, call a service in `@nexus-cms/content` or `@nexus-cms/media`, and return a typed result. Every service call that acts for a user runs inside `db.asUser(userId, ...)`, so PostgreSQL Row Level Security decides what the user can read and write. The application does not re-implement permission checks; it maps database errors (for example `42501`) to messages.

### Publishing

```mermaid
sequenceDiagram
  participant E as Editor (browser)
  participant A as Server action
  participant S as content service
  participant DB as PostgreSQL
  participant Q as Job queue
  E->>A: publishEntryAction(entryId)
  A->>S: publishEntry
  S->>DB: validate document, write revision checkpoint
  S->>DB: select publish_entry(id)  (as user)
  DB->>DB: permission, media READY, path free
  DB->>DB: insert content_versions snapshot, move live pointer
  DB->>DB: 301 redirect if the path changed, mark media public, audit
  A->>Q: emitEvent entry.published (one job per subscribed webhook)
  A->>A: revalidatePath for dashboard and public pages
```

Scheduled publishing follows the same `publishEntry` path, run by the worker as the user who scheduled it.

### Media upload

See [Media](media.md#upload-flow). The web app only creates the session, checks the uploaded size and enqueues `media.process`. The worker does everything that touches file content: type sniffing, limits, SVG and PDF checks, the malware scan, decoding and variant generation. A file can only become `READY` through the worker (service role), and only `READY` assets referenced by published content become public.

### Public rendering

```mermaid
flowchart TD
  R[GET /s/org/site/path] --> L[path layout: resolvePublicPath]
  L -->|get_published_by_path as anon| V{live version?}
  V -- yes --> P[page: render snapshot document with React]
  V -- no --> RD{find_public_redirect}
  RD -- found --> X[308 or 307]
  RD -- none --> N[404]
  P --> M[metadata, JSON-LD, theme CSS with nonce]
  P --> B[reusable blocks via get_public_blocks]
  P --> MD[media URLs: /assets/processed/...]
```

- Public pages run as `anon` and call `SECURITY DEFINER` read functions. They can only see immutable published snapshots, never drafts.
- The document is rendered with React elements; there is no stored HTML.
- Pages are rendered per request (`force-dynamic`).
- Previews (`/preview/<entryId>`) render the draft for signed-in members.

### Worker

`apps/worker/src/main.ts` runs a `JobWorker` from core and timers:

| Work                                       | Trigger                    |
| ------------------------------------------ | -------------------------- |
| `media.process`                            | Job, up to 5 attempts      |
| `webhook.deliver`                          | Job, up to 6 attempts      |
| Scheduled publish and unpublish            | Every 20 s, and at startup |
| Abandoned upload cleanup                   | Every 10 minutes           |
| Rate-limit bucket sweep (Postgres limiter) | Every 15 minutes           |
| Orphaned processed files                   | Every 6 hours              |

Job handling: each poll claims up to 10 jobs with a 60 s lease and runs them one after another. While the batch runs, the worker renews the lease of every job in it that has not finished yet, every 20 s (a third of the lease), so a long job such as a video transcode is not claimed by another worker. If a worker dies, its leases expire and the jobs become claimable again after 60 s. A failed job is retried after `min(2^attempt, 300)` seconds. A `PermanentJobError` (and an unknown job name) moves the job to `dead` immediately. The worker polls every `WORKER_POLL_MS` when idle. On `SIGTERM` or `SIGINT` it stops the timers, finishes the current batch and exits. `--once` (`pnpm --filter @nexus-cms/worker drain`) runs due schedules, drains the queue and exits. A configuration error exits with code 2.

Jobs are idempotent: `media.process:<uploadId>` and `webhook.deliver:<deliveryId>` keys prevent duplicates, and a finished job is not run again.

## Security model

- **Tenant isolation in the database.** RLS on every table, composite foreign keys between site-owned rows, role rank and last-admin triggers, publish permission triggers. SQL tests in `database/tests/rls.sql` run in CI. See [Database](database.md).
- **Drafts are never public.** Anonymous access goes through functions that return published snapshots only.
- **Uploads are untrusted** until the worker has identified, checked, scanned and re-encoded them. Originals and quarantine objects are never served publicly.
- **Documents are data.** Editor content is validated against an allow-list on save and read and rendered with React. Links are limited to safe protocols; embeds to YouTube and Vimeo.
- **Secrets.** Session, verification, reset, invitation and API key tokens are random and stored as SHA-256 hashes. Webhook secrets are encrypted with AES-256-GCM (`NEXUS_SECRETS_KEY`). Asset and upload URLs are signed with `NEXUS_SIGNING_SECRET`.
- **Production guards.** `loadConfig` refuses example secrets, the noop scanner, local file storage, console email, disabled email verification, insecure webhooks and a non-https app URL when `NEXUS_ENV=production`.
- **HTTP headers.** `apps/web/src/proxy.ts` sets a Content-Security-Policy with a per-request nonce on pages: `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' <storage origin>; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` (plus `upgrade-insecure-requests` on https; `'unsafe-eval'` and `ws:` only in development). `next.config.ts` adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and a restrictive `Permissions-Policy` to every response. Media responses have their own sandboxed CSP.
- **Rate limits** on sign-in, sign-up, reset, password change, invitations, uploads, OIDC and the API, shared through PostgreSQL. See [Authentication](authentication.md#rate-limits).
- **Webhooks** are HMAC-signed and, in production, refuse private addresses. The receiver's host is resolved once and the connection is pinned to the checked address, so DNS rebinding cannot redirect a delivery ([API](api.md#address-rules)).

Known limitations are listed in [SECURITY.md](../SECURITY.md).

## Entity relationships (core)

```mermaid
erDiagram
  users ||--o| profiles : has
  organizations ||--o{ organization_members : has
  organizations ||--o{ sites : owns
  sites ||--o{ site_members : grants
  sites ||--|| site_settings : has
  sites ||--o{ content_types : defines
  content_types ||--o{ content_entries : types
  content_entries ||--o{ content_revisions : history
  content_entries ||--o{ content_versions : snapshots
  content_entries ||--o| seo_metadata : has
  content_entries ||--o{ content_relationships : references
  content_entries ||--o{ publishing_schedules : schedules
  sites ||--o{ content_blocks : reusable
  sites ||--o{ redirects : has
  sites ||--o{ media_assets : owns
  media_uploads ||--o| media_assets : produces
  media_assets ||--o{ media_variants : has
  media_assets ||--o{ media_usage : used_by
  content_entries ||--o{ media_usage : references
  sites ||--o{ api_keys : has
  sites ||--o{ webhooks : has
  webhooks ||--o{ webhook_deliveries : logs
  roles ||--o{ role_permissions : grants
  organization_members }o--|| roles : holds
```
