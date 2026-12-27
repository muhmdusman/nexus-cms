# NEXUS CMS: Project Plan and Status

Last updated: 2026-12-01. "Verified" means executed, with the stated result, in CI (GitHub Actions: real PostgreSQL 17, SeaweedFS, ClamAV, Chromium) or locally where noted. "Implemented" means the code exists on `main`; whether it has been run is stated per item. Task-level tracking for the completed `feature/complete-cms` phase is in [PROJECT_COMPLETION.md](PROJECT_COMPLETION.md). Rules, repository map and task routing for agents are in [AGENTS.md](AGENTS.md).

## 1. Direction

Provider-independent (ADR-0008). Local default: PostgreSQL, an S3-compatible store (SeaweedFS), Sharp, a Postgres-backed worker, console email. AWS, Cloudflare and Supabase are optional deployment targets behind ports. License: Apache-2.0.

## 2. Status

### 2.1 First phase (merged in PRs #1 and #5)

| Area                                                                                                                                                                                                      | Evidence                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Acceptance flow: sign up, organization, website, article, image upload and processing, SEO, preview, publish, public page with optimized assets, unpublish                                                | Playwright, production build, real worker: passes on the host and against the Docker images |
| Security properties in that flow: anonymous users cannot reach drafts, originals or quarantine; another tenant gets 404; a disguised HTML file named `.png` is rejected                                   | Same Playwright test                                                                        |
| Database: schema applies on PostgreSQL 17; RLS on every table; tenant isolation, role escalation, publish and unpublish permissions, public snapshot reads, media visibility, cross-site media references | `database/tests/rls.sql`, plus a CI check that every public table has RLS                   |
| Ports and local adapters, Postgres adapters, S3 adapter against SeaweedFS, ClamAV with EICAR, SMTP against Mailpit                                                                                        | Package test suites in CI                                                                   |
| Media pipeline (images), editor document model, content services, SEO package, configuration guards, migration runner                                                                                     | Package test suites in CI                                                                   |
| Members and invitations, password reset                                                                                                                                                                   | Service tests on Postgres and browser tests through real SMTP                               |

### 2.2 CMS phase (`feature/complete-cms`, merged into `main` in PR #6 on 2026-12-01)

Before this phase, CI on `main` had run the first-phase features above. The phase added the features below. The verification described here was run on the branch before the merge; the checks repeated on `main` after the merge are in section 2.3.

**Verified locally on this branch** (sandbox with the toolchain bundle: PostgreSQL 17, SeaweedFS, Mailpit, ffmpeg, Chromium). All of these passed:

- `pnpm typecheck` for every package, app and example; ESLint (`pnpm lint`); Prettier (`pnpm format:check`).
- Unit tests of every package: ui 63, blocks 92, themes 29, editor 131, seo 95, core 52, sdk 21, web 56, runtime 7, oidc 4.
- Suites against real services: adapter-postgres 43, content 51, media 64 (including video with ffmpeg), adapter-s3 16 (SeaweedFS), adapter-smtp 4 (Mailpit).
- SQL security tests (`database/tests/rls.sql`).
- `next build` of the web app.
- The 11 Playwright spec files (16 tests) against the production build with the real worker: acceptance, api-sdk, content-model, editor, media-library, members, oidc, password-reset, profile-security, roles-workflow, seo-redirects.

**Remote CI:** [run 46335789582](https://github.com/muhmdusman/nexus-cms/actions/runs/46335789582) on commit `cd2c744` passed all five jobs on the first attempt: core (typecheck, lint, format check, all unit tests, web build), local stack (migrations, RLS checks, database, S3, SMTP and ffmpeg suites), end-to-end (16 Playwright tests passed), ClamAV with a real clamd, and Docker images with the acceptance spec.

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

Fixed on this branch and covered by the runs above: OIDC account linking (only accounts without an external identity are linked; linking an unverified account removes its password and sessions), automatic resend of the verification link on sign-in, media in reusable blocks made public and protected from deletion, webhook delivery pinned to the checked address with IPv4-mapped IPv6 ranges blocked and `media.deleted` emitted, worker lease renewal for long jobs, case-insensitive and encoding-independent redirect matching, a 60-second minimum lead time and 366-day cap for both schedule actions, sitemap types requiring `seo.manage` (the whole settings save is rolled back otherwise), session last activity on the profile page, site-relative links rendered with the site base path, and the ESLint and Prettier configuration.

### 2.3 Checked on `main` after the merge (2026-12-01, commit `3595e56`)

Run locally in an agent sandbox without Docker services (Node 24, pnpm 10.34.9): `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` (603 passed, 0 failed, 12 skipped because their PostgreSQL, S3, SMTP or ClamAV service was not configured) and `pnpm build` all passed. Not run in that session: `pnpm test:db`, the service-backed suites and `pnpm e2e`.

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

| Item                                 | Notes                                                                                                                                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Custom domains                       | `site_domains` and `resolve_site()` exist; sites are only served under `/s/<org>/<site>`.                                                                                                    |
| Locales                              | Only `en` entries are routed publicly; listings, sitemap and feed do not filter by locale.                                                                                                   |
| Rendered HTML                        | `content_versions.rendered_html` is not filled; published pages and the API render from the stored document on each request.                                                                 |
| Redirect status codes                | Next.js server components send only 307 and 308, so stored 301 and 302 redirects are served as 308 and 307 (ADR-0009).                                                                       |
| API key last use                     | `last_used_at` is updated when the key authenticates, before scope checks, so a request refused for a missing scope still counts as use.                                                     |
| Editor validator and Tiptap schema   | The server validator and the Tiptap schema are separate definitions. A test checks that their node and mark sets match and that a sample document round-trips; other rules can still differ. |
| ClamAV and large videos              | clamd's default 25 MB stream limit (`StreamMaxLength`) is below the 200 MiB `MAX_VIDEO_UPLOAD_BYTES` default; larger videos fail processing until the clamd limit is raised.                 |
| Docker image test                    | The CI job that runs the Docker images runs only the acceptance spec, not the other 10 Playwright spec files.                                                                                |
| Public page caching                  | Pages render per request; no ISR or tag revalidation.                                                                                                                                        |
| Cloudflare and AWS targets           | Not started (ADR-0002 spike; `deployments/aws` is a plan).                                                                                                                                   |
| Accessibility and performance audits | Planned before a release.                                                                                                                                                                    |

## 5. Roadmap

1. ~~**Finish the CMS phase:** review and merge the pull request.~~ Done: PR #6 merged on 2026-12-01.
2. **Sites:** custom domains, multi-locale routing, ISR or cache tags for published pages.
3. **Deployment targets:** VPS guide with systemd units, Cloudflare spike, AWS stack with SQS and GuardDuty adapters, release process.
4. **Release:** performance budget, accessibility audit, threat-model review.

## 6. Branches

`main` holds all merged work. Every other remote branch is finished and fully contained in `main` (checked file by file on 2026-12-01). Some show as "ahead of `main`" in git only because PRs #1 and #5 were squash-merged, so their original commits are not ancestors of `main`.

| Branch                                | Last commit | How it reached `main`                                                                 | Merge it again?                       |
| ------------------------------------- | ----------- | ------------------------------------------------------------------------------------- | ------------------------------------- |
| `feature/migration-runner`            | `5f1cd10`   | Squash-merged as `5553937` (PR #1); tree identical to that commit                     | No: older snapshot, would delete code |
| `feature/smtp-and-members`            | `a2b2b64`   | Squash-merged as `f69971c` (PR #5); tree identical to that commit                     | No: older snapshot, would delete code |
| `architecture/provider-agnostic-core` | `fbb457b`   | Integration branch for PRs #2, #3 and #4; tree identical to `f69971c`                 | No: older snapshot, would delete code |
| `toolchain/bundle`                    | `7634c06`   | Ancestor of `main` (built on by `feature/complete-cms`); only used by `toolchain.yml` | No: nothing to merge                  |
| `feature/complete-cms`                | `dd0fe5f`   | Merged with a merge commit as `3595e56` (PR #6)                                       | No: nothing to merge                  |

The older branches contain nine web files that `main` no longer has (`app/dashboard/page.tsx`, `app/dashboard/sites/[siteId]/page.tsx`, `app/robots.ts`, `app/s/[org]/[site]/page.tsx`, `app/s/[org]/[site]/[slug]/page.tsx`, `components/article-editor.tsx`, `components/simple-form.tsx`, `components/ui.tsx`, `lib/images.ts`, all under `apps/web/src/`). They were replaced on purpose in commits `0e3009e` and `2e1a735` by the `(overview)` dashboard routes, `app/robots.txt/route.ts`, the `(home)` and `[...path]` site routes, `components/editor/entry-editor.tsx`, `@nexus-cms/ui`, and `lib/media-url.ts` with `lib/render.tsx`. Do not restore them.

## 7. Development log

- **2026-11-29 (1)**: Environment inspection, ADRs, first schema draft.
- **2026-11-29 (2)**: Provider-independence rework: Apache-2.0, provider-neutral schema, `@nexus-cms/core` ports and adapters with contract tests.
- **2026-11-29 (3)**: Used GitHub Actions as the execution environment (the authoring sandbox cannot install packages or run services). Built and verified: SQL security tests, Postgres and S3 adapters, media pipeline, editor and content packages, Next.js app, worker, Docker images, Playwright acceptance flow, real ClamAV. Bugs found by real execution rather than review: citext broken by a blanket function revoke; SeaweedFS unable to store real objects with default volume sizing; React server actions rejecting ProseMirror's null-prototype attrs; `NODE_ENV` in `.env.example` breaking `next build`; corepack selecting pnpm 12 for `pnpm@10`.
- **2026-11-29 (4)**: Merged the first PR. Migration runner (found and tested edited-file detection), SMTP adapter, member management and invitations with migration 0005 (last-admin protection, rank rules, accepting an invitation verifies the mailbox). New bugs found by running it: Next's route announcer is also `role=alert` (selector), React 19 wipes the email field after a failed action (fixed by echoing non-secret values).
- **2026-11-29 (5)**: Branch `feature/complete-cms`: CMS content model (migration 0006), editor, media, SEO, UI packages, API, webhooks, SDK, OIDC. Local toolchain bundle (`toolchain.yml`). Documentation rewritten against the code (docs/, ADR-0009, ADR-0010, package READMEs).
- **2026-11-29 (6)**: Fixes on `feature/complete-cms` for the gaps found while documenting: OIDC linking, verification resend, reusable block media, webhook address pinning and IPv6 checks, `media.deleted`, job lease renewal, redirect matching, schedule limits, sitemap permission, session last activity, site-relative links, ESLint and Prettier configuration. Full local run with the toolchain bundle passed, then remote CI passed (see section 2.2).
- **2026-12-01**: Merged PR #6 (`feature/complete-cms`) into `main`. Audited every remote branch against `main` (all contained, see section 6) and repeated the local checks on `main` (section 2.3). Restructured the agent documentation: `AGENTS.md` gained a reading order, repository map, task routing, sandbox notes and branch rules; steering and skill files were corrected against the code.
