# NEXUS CMS: Project Plan and Status

Last updated: 2026-11-29. "Verified" means executed, with the stated result, in CI (GitHub Actions: real PostgreSQL 17, SeaweedFS, ClamAV, Chromium) or locally where noted. "Implemented" means the code exists on the branch; whether it has been run is stated per item. Task-level tracking for the current branch is in [PROJECT_COMPLETION.md](PROJECT_COMPLETION.md).

## 1. Direction

Provider-independent (ADR-0008). Local default: PostgreSQL, an S3-compatible store (SeaweedFS), Sharp, a Postgres-backed worker, console email. AWS, Cloudflare and Supabase are optional deployment targets behind ports. License: Apache-2.0.

## 2. Status

### 2.1 Verified on `main` (first phase)

| Area                                                                                                                                                                                                      | Evidence                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Acceptance flow: sign up, organization, website, article, image upload and processing, SEO, preview, publish, public page with optimized assets, unpublish                                                | Playwright, production build, real worker: passes on the host and against the Docker images |
| Security properties in that flow: anonymous users cannot reach drafts, originals or quarantine; another tenant gets 404; a disguised HTML file named `.png` is rejected                                   | Same Playwright test                                                                        |
| Database: schema applies on PostgreSQL 17; RLS on every table; tenant isolation, role escalation, publish and unpublish permissions, public snapshot reads, media visibility, cross-site media references | `database/tests/rls.sql`, plus a CI check that every public table has RLS                   |
| Ports and local adapters, Postgres adapters, S3 adapter against SeaweedFS, ClamAV with EICAR, SMTP against Mailpit                                                                                        | Package test suites in CI                                                                   |
| Media pipeline (images), editor document model, content services, SEO package, configuration guards, migration runner                                                                                     | Package test suites in CI                                                                   |
| Members and invitations, password reset                                                                                                                                                                   | Service tests on Postgres and browser tests through real SMTP                               |

### 2.2 Implemented on `feature/complete-cms`

Before this branch, CI on `main` had run the first-phase features above. The branch adds the features below. The branch's own test suites and browser tests are being extended and run locally with the toolchain bundle; remote CI has not run yet. Do not treat these as verified until PROJECT_COMPLETION.md marks them.

| Area          | What exists in code                                                                                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content model | Built-in post, page, landing page, category, tag and author types; custom types with typed fields and references; URL prefixes and one address per entry (migration 0006, ADR-0009)                                        |
| Workflow      | Review requests and requested changes, scheduled publish and unpublish run by the worker, archive, restore, duplicate, permanent delete, revision history and restore, automatic 301 redirects on path change              |
| Editor        | Tables, callouts, code highlighting, video, file attachments, YouTube and Vimeo embeds, blocks and reusable blocks, slash menu, block move shortcuts, Markdown import and export, conflict detection, local draft recovery |
| Media         | Library with search and filters, details, title and alt text, usage, deletion rules, orphan cleanup; video transcoding with ffmpeg; PDF checks and downloads                                                               |
| SEO           | Analyzer in the editor, site SEO settings, JSON-LD per page type, sitemap with images, app-wide robots.txt with per-site rules, redirect manager, RSS feed                                                                 |
| UI            | `@nexus-cms/ui`, `@nexus-cms/blocks` (12 blocks), `@nexus-cms/themes` (4 themes with overrides), dashboard overview, activity log, settings, profile with sessions, dark mode                                              |
| Auth and API  | OIDC single sign-on, site roles UI, Postgres-backed shared rate limiting, CSP with per-request nonces, API keys with scopes, REST API v1 with OpenAPI, signed webhooks, `@nexus-cms/sdk`, examples                         |
| Docs          | `docs/` covers installation through troubleshooting; package READMEs for every package and app                                                                                                                             |

Not verified at all: Windows and macOS, browsers other than Chromium, load and performance, an accessibility audit beyond the axe checks in the UI and blocks packages.

## 3. Decisions

ADRs 0001-0010 in `docs/adr`. Notable changes during implementation:

- **MinIO replaced by SeaweedFS** for local S3. MinIO stopped publishing images (October 2025) and archived its repository. SeaweedFS is Apache-2.0 with an official image. The app only uses the S3 API, so any S3-compatible server works.
- **Presigned PUT with exact size** replaces presigned POST with a size range, because PUT can sign `Content-Length`. The server re-checks size after upload.
- **`NEXUS_ENV`** separates "production rules" from `NODE_ENV`, so a production build can run against local services in CI.
- **Content types as data with URL prefixes** and database-generated redirects on publish (ADR-0009).
- **Redirect status mapping:** Next.js server components emit only 307/308, so stored 301/302 are served as 308/307 (ADR-0009).
- **API keys act as their creator, limited by scopes; webhooks go through the job queue** with HMAC signatures (ADR-0010).
- **Rate limits in PostgreSQL** (`rate_limits` table) instead of Redis, so several web instances share limits without another service.
- **Published pages render per request** from the stored document; `content_versions.rendered_html` is not filled.

## 4. Known gaps and risks

| Item                                 | Notes                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Custom domains                       | `site_domains` and `resolve_site()` exist; sites are only served under `/s/<org>/<site>`.                                                                      |
| Locales                              | Only `en` entries are routed publicly; listings, sitemap and feed do not filter by locale.                                                                     |
| OIDC account linking                 | Links to an existing account by email even if that account never verified its email, and marks it verified. Needs a fix before enabling SSO with open sign-up. |
| Email verification resend            | Not implemented.                                                                                                                                               |
| Reusable block media                 | Media inside reusable blocks is not recorded in `media_usage`, so it is not made public on publish (to be confirmed).                                          |
| Webhook SSRF hardening               | DNS is checked before the request (rebinding window); some IPv4-mapped IPv6 ranges are not blocked. `media.deleted` is not emitted.                            |
| Worker job lease                     | 60 s lease, no renewal; long video transcodes can be picked up twice.                                                                                          |
| ClamAV and large videos              | clamd's default 25 MB stream limit is below the 200 MiB video default.                                                                                         |
| Redirect sources                     | Matched against the lowercased path; sources with uppercase or non-ASCII characters never match.                                                               |
| Public page caching                  | Pages render per request; no ISR or tag revalidation.                                                                                                          |
| Lint and format config               | `pnpm lint` and `pnpm format:check` run in CI but no ESLint flat config or Prettier config was present when the docs were written.                             |
| Cloudflare and AWS targets           | Not started (ADR-0002 spike; `deployments/aws` is a plan).                                                                                                     |
| Accessibility and performance audits | Planned before a release.                                                                                                                                      |

## 5. Roadmap

1. **Finish this branch:** full test run, extended browser tests, security review, one CI run, pull request (PROJECT_COMPLETION.md section M10).
2. **Fixes from the gaps above:** OIDC linking, reusable block media, webhook address checks, lease renewal for long jobs.
3. **Sites:** custom domains, multi-locale routing, ISR or cache tags for published pages.
4. **Deployment targets:** VPS guide with systemd units, Cloudflare spike, AWS stack with SQS and GuardDuty adapters, release process.
5. **Release:** performance budget, accessibility audit, threat-model review.

## 6. Development log

- **2026-11-29 (1)**: Environment inspection, ADRs, first schema draft.
- **2026-11-29 (2)**: Provider-independence rework: Apache-2.0, provider-neutral schema, `@nexus-cms/core` ports and adapters with contract tests.
- **2026-11-29 (3)**: Used GitHub Actions as the execution environment (the authoring sandbox cannot install packages or run services). Built and verified: SQL security tests, Postgres and S3 adapters, media pipeline, editor and content packages, Next.js app, worker, Docker images, Playwright acceptance flow, real ClamAV. Bugs found by real execution rather than review: citext broken by a blanket function revoke; SeaweedFS unable to store real objects with default volume sizing; React server actions rejecting ProseMirror's null-prototype attrs; `NODE_ENV` in `.env.example` breaking `next build`; corepack selecting pnpm 12 for `pnpm@10`.
- **2026-11-29 (4)**: Merged the first PR. Migration runner (found and tested edited-file detection), SMTP adapter, member management and invitations with migration 0005 (last-admin protection, rank rules, accepting an invitation verifies the mailbox). New bugs found by running it: Next's route announcer is also `role=alert` (selector), React 19 wipes the email field after a failed action (fixed by echoing non-secret values).
- **2026-11-29 (5)**: Branch `feature/complete-cms`: CMS content model (migration 0006), editor, media, SEO, UI packages, API, webhooks, SDK, OIDC. Local toolchain bundle (`toolchain.yml`). Documentation rewritten against the code (docs/, ADR-0009, ADR-0010, package READMEs).
