# NEXUS CMS: Project Plan and Status

Last updated: 2026-11-29. "Verified" means executed, with the stated result, in CI on this branch (GitHub Actions: real PostgreSQL 17, SeaweedFS, ClamAV, Chromium) or locally where noted. "Written" means the code exists but has not been executed.

## 1. Direction

Provider-independent (ADR-0008). Local default: PostgreSQL, an S3-compatible store (SeaweedFS), Sharp, a Postgres-backed worker, console email. AWS, Cloudflare and Supabase are optional deployment targets behind ports. License: Apache-2.0.

## 2. Verified status

| Area | Evidence |
| --- | --- |
| Acceptance flow: sign up, organization, website, article, image upload and processing, SEO, preview, publish, public page with optimized assets, unpublish | Playwright, production build, real worker: passes on the host and against the Docker images |
| Security properties in that flow: anonymous users cannot reach drafts, originals or quarantine; another tenant gets 404; a disguised HTML file named `.png` is rejected | Same Playwright test |
| Database: schema applies on PostgreSQL 17; RLS on every table; tenant isolation, role escalation, publish and unpublish permissions, public snapshot reads, media visibility, cross-site media references | `database/tests/rls.sql`, about 60 assertions, plus a CI check that every public table has RLS |
| Ports and local adapters | `@nexus-cms/core`: 43 tests (1 skipped by design), strict `tsc` |
| PostgreSQL adapters (Database with RLS identity, job queue, auth store) | 26 tests against real Postgres, including concurrent claiming and atomic token use |
| S3-compatible adapter | 16 tests against SeaweedFS, including browser-style presigned PUT rejecting wrong size, type, key and expiry, and multi-MB objects |
| Media pipeline | 51 tests: magic bytes, size, pixels, corrupt and truncated files, SVG active content, scanner gate, duplicate jobs, partial failure and retry, abandoned-upload cleanup, end to end on Postgres |
| ClamAV adapter | Contract suite plus EICAR detection against a real clamd |
| Editor document model | 36 tests: XSS vectors, link protocols, limits, Tiptap schema equals the allow-list |
| Content services | 14 tests on Postgres: autosave conflicts, revisions, SEO, media usage, publish snapshots, tenant isolation |
| SEO package | 11 tests: metadata, JSON-LD validity and script-safe serialization, sitemap, robots |
| Configuration guards | 8 tests: production refuses example secrets, noop scanner, local files, plain HTTP, unverified email, console email |
| Migration runner | 8 tests on throwaway databases: ordering, idempotency, edited-file detection, missing file, rollback, concurrency, real migrations on an empty database |
| SMTP adapter | 4 tests against real Mailpit, including header-injection attempts |
| Members and invitations | 6 service tests on Postgres plus SQL tests for last-admin protection and rank rules; browser test: invite, accept via the emailed link (through sign-up), role change, removal, link reuse |
| Password reset | Browser test through real SMTP: single-use link, old sessions ended, old password refused |

Not verified: running `pnpm dev` on a developer laptop (CI runs the production build and the containers), Windows and macOS, real browsers other than Chromium, load and performance, accessibility audit beyond semantic markup.

## 3. Decisions

ADRs 0001-0008 in `docs/adr`. Notable changes during implementation:
- **MinIO replaced by SeaweedFS** for local S3. MinIO stopped publishing images (October 2025) and archived its repository. SeaweedFS is Apache-2.0 with an official image. The app only uses the S3 API, so any S3-compatible server works.
- **Presigned PUT with exact size** replaces presigned POST with a size range, because PUT can sign `Content-Length`. The server re-checks size after upload.
- **`NEXUS_ENV`** separates "production rules" from `NODE_ENV`, so a production build can run against local services in CI.

## 4. Known gaps and risks

| Item | Notes |
| --- | --- |
| Rate limiting is per process | Add a Redis cache adapter before running several web instances. |
| No Content-Security-Policy with nonces | Hardening headers exist; strict CSP needs a proxy/middleware step. |
| Google OAuth | Not implemented. |
| Site-level role assignments | Schema supports them; the UI assigns organization roles only. |
| Editor | No tables, callouts, slash menu, drag handles, Markdown import/export, video or embeds yet. |
| Scheduled publishing | Schema exists; no scheduler job. |
| Published pages are rendered per request | ISR and tag revalidation planned; interacts with the Cloudflare decision. |
| Cloudflare target | vinext spike not run (ADR-0002). |
| AWS target | CDK plan only; SQS and GuardDuty adapters not written. |
| No accessibility or performance audits | Planned before a release. |
| `@nexus-cms/ui`, blocks, themes, hooks, sdk, docs site | Not started. |

## 5. Roadmap

1. **Hardening**: CSP with nonces, shared rate limiting (Redis adapter), Google OAuth, site-level roles UI.
2. **Editor**: slash menu, tables, callouts, Markdown import and export, drag and drop, embeds.
3. **Content engine**: custom content types and fields UI, relationships, scheduling, search, redirects manager, sitemap index.
4. **UI ecosystem**: extract `@nexus-cms/ui`, skeletons, block library, themes, Fumadocs site.
5. **Deployment targets**: Cloudflare spike, AWS CDK stack with SQS and GuardDuty adapters, VPS guide, release process.
6. **Release**: performance budget, accessibility audit, threat-model review, example sites.

## 6. Development log

- **2026-11-29 (1)**: Environment inspection, ADRs, first schema draft.
- **2026-11-29 (2)**: Provider-independence rework: Apache-2.0, provider-neutral schema, `@nexus-cms/core` ports and adapters with contract tests.
- **2026-11-29 (3)**: Used GitHub Actions as the execution environment (the authoring sandbox cannot install packages or run services). Built and verified: SQL security tests, Postgres and S3 adapters, media pipeline, editor and content packages, Next.js app, worker, Docker images, Playwright acceptance flow, real ClamAV. Bugs found by real execution rather than review: citext broken by a blanket function revoke; SeaweedFS unable to store real objects with default volume sizing; React server actions rejecting ProseMirror's null-prototype attrs; `NODE_ENV` in `.env.example` breaking `next build`; corepack selecting pnpm 12 for `pnpm@10`.
- **2026-11-29 (4)**: Merged the first PR. Migration runner (found and tested edited-file detection), SMTP adapter, member management and invitations with migration 0005 (last-admin protection, rank rules, accepting an invitation verifies the mailbox). New bugs found by running it: Next's route announcer is also `role=alert` (selector), React 19 wipes the email field after a failed action (fixed by echoing non-secret values).
