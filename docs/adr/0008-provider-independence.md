# ADR-0008: Infrastructure independence through ports and adapters

Status: Accepted (2026-11-29). Supersedes the provider-specific parts of ADR-0001, ADR-0002 and ADR-0005.

## Decision

NEXUS CMS runs fully locally on open-source services and deploys to several providers without changes to business logic. No cloud account is needed for development.

1. **Ports.** `@nexus-cms/core` defines interfaces: `Database`, `AuthProvider`, `ObjectStorage`, `JobQueue`, `MalwareScanner`, `EmailSender`, `AssetDelivery`, `Cache`. Business logic and the web app depend only on these.
2. **Adapters.** Each port has adapters. Those without third-party dependencies live in core (local filesystem, in-memory queue and cache, console email, Noop and ClamAV scanners, local auth, local delivery). Adapters that need an SDK get their own package so a deployment installs only what it uses.
3. **Composition root.** One module in each app reads configuration, picks adapters, and builds a container. It is the only place that names concrete adapters.
4. **Contract tests.** Each port has a shared suite in `@nexus-cms/core/testing`. Every adapter must pass it.

| Port           | Default (local)                                       | Optional adapters                                                         |
| -------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| Database       | PostgreSQL via `pg`                                   | Any Postgres, including Supabase and managed services (connection string) |
| Auth           | Local password auth, DB sessions                      | Supabase Auth, OIDC/Google                                                |
| ObjectStorage  | S3 API against SeaweedFS (MinIO is archived upstream) | AWS S3, Cloudflare R2; filesystem for tests                               |
| JobQueue       | Postgres (`FOR UPDATE SKIP LOCKED`)                   | SQS; memory for tests                                                     |
| MalwareScanner | Noop (dev only) or ClamAV                             | GuardDuty (AWS)                                                           |
| EmailSender    | Console                                               | SMTP, SES, Resend                                                         |
| AssetDelivery  | App-served `/assets/*`                                | CloudFront or any CDN base URL                                            |
| Cache          | Memory                                                | Redis, Cloudflare KV                                                      |

## Database

PostgreSQL is the one non-negotiable dependency. It is reached over the Postgres protocol, never through a vendor SDK, so Supabase is "a Postgres plus optional Auth", not a code dependency. Row Level Security stays, because it protects tenants regardless of host. The schema reads the caller from `request.jwt.claims` (via `private.current_user_id()`). The `Database` port sets it per transaction together with `SET LOCAL ROLE`. Supabase-only extras are in `deployments/supabase/`.

## Media pipeline

The pipeline is a job handler (`media.process`) that reads from quarantine, validates, requires a `clean` scan verdict, runs Sharp, writes `processed/`, then marks the asset `READY`. It is the same function whether invoked by the local worker, a container worker, or a Lambda wrapper behind SQS. A scanner returning `error` blocks processing. Assets are never deliverable from `quarantine/` (enforced by `LocalAssetDelivery` and the key prefix rules).

## Runtime targets

The web app must run as a normal Node server (`next start`/standalone container) as the baseline. Cloudflare Workers (vinext or OpenNext, ADR-0002) is a deployment target, not the baseline. Node-only adapters (filesystem, raw TCP to ClamAV) are composed only in the Node container; Worker deployments compose HTTP-based adapters (S3 API, Hyperdrive/pooled Postgres).

## Deployment models

See `docs/deployment.md`: local, Docker self-host, VPS, Cloudflare, AWS, Supabase-backed.

## Consequences

- More packages and indirection. Controlled by creating an adapter package only when its first deployment needs it.
- The Supabase JS SDK and AWS SDK are no longer assumed. The S3 adapter uses the AWS SDK v3 S3 client against any S3-compatible endpoint, as that is the established client.
- The earlier requirement list (Supabase Auth/Edge Functions/Realtime, AWS-only pipeline) becomes "supported provider options", not defaults. This changes the original brief; it was requested by the project owner on 2026-11-29.
- `background_jobs` and `media_processing_jobs` need a follow-up migration for the Postgres queue (lease, idempotency key, attempts). Tracked in the backlog.

## Addendum (2026-11-29): MinIO replaced by SeaweedFS

MinIO stopped publishing binaries and container images in October 2025 and its repository was archived in 2026, so it is no longer a sensible default. The local S3-compatible server is now SeaweedFS (Apache-2.0, official image, S3 gateway). Nothing in the application changed except configuration, which is the point of the port. The SeaweedFS command in `docker-compose.yml` sets explicit volume sizing (`-master.volumeSizeLimitMB`, `-volume.max`): it needs this on small disks or it cannot store objects larger than its metadata-inline size (found and fixed through the end-to-end test).
