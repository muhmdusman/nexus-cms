# NEXUS CMS: Project Plan and Status

Last updated: 2026-11-29. Statuses are literal. "Verified" means executed here with the stated result. "Written" means files exist and have not been run.

## 1. Direction

NEXUS CMS is provider-independent (ADR-0008). It runs locally on PostgreSQL, SeaweedFS (S3 API), Sharp, a Postgres-backed worker, and a console email adapter, with no cloud accounts. AWS, Cloudflare, Supabase are optional deployment targets behind ports. License: Apache-2.0 (`LICENSE`, `NOTICE`).

## 2. Status

| Area | Status |
| --- | --- |
| `@nexus-cms/core` ports (Database, Auth, ObjectStorage, JobQueue, MalwareScanner, EmailSender, AssetDelivery, Cache) | Written, **typechecked (tsc strict, 0 errors)** |
| Local adapters: LocalFsStorage, MemoryJobQueue + JobWorker, Noop/ClamAV scanners, Console/Memory email, MemoryCache, LocalAssetDelivery, LocalAuthProvider | **Verified: 42 tests pass, 1 skipped by design** (`node --test`). Mutation check: deliberately broken guards made 2-3 tests fail each |
| ClamAV adapter | Verified against a **fake clamd** speaking the INSTREAM protocol. **Not yet run against real ClamAV** |
| Port contract suites (`@nexus-cms/core/testing`) | Verified for the adapters above |
| Database schema (`database/migrations`) | Written, provider-neutral, **not executed**. CI `local-stack` job will be its first run |
| `docker-compose.yml` (Postgres, SeaweedFS S3, ClamAV profile) | YAML parses. **Never started** (no container runtime in the authoring sandbox) |
| `.env.example` | Written |
| CI (`.github/workflows/ci.yml`) | Written, never run |
| S3-compatible adapter (SeaweedFS/AWS/R2) | **Not started** (needs AWS SDK, registry blocked here) |
| Postgres adapters (Database, JobQueue, AuthStore) | **Not started** (needs `pg`) |
| Media worker (Sharp), web app, editor, SEO, UI | **Not started** |
| Final acceptance flow (clone, install, run, sign up, ... publish) | **Not met** |

## 3. Environment findings (2026-11-29, authoring sandbox)

- Node v22.23.4 runs TypeScript directly (type stripping) and has `node:test`. That is why the core package has zero runtime dependencies and was fully testable here.
- The npm registry returns 403 for every package (`react`, `next`, `zod`, `vitest`, ...). Nothing can be installed. Vitest, Next.js, `pg`, Sharp, the AWS SDK and Tiptap therefore cannot be used or tested in this sandbox. Core tests use `node:test` for the same reason. Vitest is still planned for app and UI packages.
- No Postgres, no working container runtime, no `psql`. Docker CLI present, daemon unusable.
- A global `tsc` 5.9.2 exists; `@types/node` was borrowed from `/opt/kiro-agent` through `--typeRoots` for the typecheck.
- web_fetch of docs sites is blocked; the vinext findings come from search snippets.

Consequence: everything that needs a package install or a running service is authored by hand and validated in CI (GitHub Actions has network and Docker) or on a developer machine.

## 4. Decisions

| ADR | Outcome |
| --- | --- |
| [0001](docs/adr/0001-monorepo-and-hosting.md) | pnpm + Turborepo monorepo (hosting split superseded by 0008) |
| [0002](docs/adr/0002-cloudflare-nextjs-runtime.md) | Cloudflare is an optional target; vinext gated by a spike |
| [0003](docs/adr/0003-editor-tiptap.md) | Tiptap |
| [0004](docs/adr/0004-tenancy-and-rls.md) | org to site tenancy, RLS, permission tables |
| [0005](docs/adr/0005-media-pipeline.md) | Quarantine to processed pipeline, generalized by 0008 |
| [0006](docs/adr/0006-publishing-model.md) | Immutable published snapshots |
| [0007](docs/adr/0007-package-boundaries.md) | Create packages when first used |
| [0008](docs/adr/0008-provider-independence.md) | **Ports and adapters; local-first** |

Resolved: license (Apache-2.0), malware scanner (ClamAV default, GuardDuty optional, Noop dev-only).
Open: copyright holder name for `NOTICE` (currently "The NEXUS CMS Contributors"); Google OAuth app for non-local environments.

## 5. Roadmap to the acceptance flow (local, no cloud credentials)

Each step ends with an executed check.

1. **Toolchain.** A machine with registry access: `pnpm install`, commit `pnpm-lock.yaml`. CI green on `core`.
2. **Schema validated.** CI `local-stack` passes (migrations apply, RLS on every table). Add `database/tests` SQL: cross-tenant denial, publish permission, anon sees only live snapshots.
3. **Postgres adapters.** `Database` (`pg`, `SET LOCAL ROLE` + claims), `PostgresJobQueue`, `PostgresAuthStore`. Run the existing contract suites against Compose Postgres. Follow-up migration for queue columns and auth sessions/tokens tables.
4. **S3 adapter.** AWS SDK v3 client with endpoint override. Run the storage contract against SeaweedFS.
5. **Media worker.** `media.process`: validate (magic bytes, size, pixels), scan, Sharp variants, write processed, mark `READY`. Tests: wrong magic bytes, bomb, SVG with script, duplicate job, scanner error blocks processing.
6. **Web app (Node baseline).** Composition root, sign-up/in, create org and site, article editor (Tiptap) with autosave, upload via presigned PUT, publish, public page. Playwright covers the full acceptance flow against the Compose stack.
7. **SEO basics** in publish flow, then M4 items.
8. Optional adapters in this order: ClamAV against real clamd, SMTP, Redis, Supabase Auth, AWS (S3, SQS, GuardDuty, CloudFront), Cloudflare (after spike).

## 6. Package plan

| Package | State |
| --- | --- |
| `core` | Exists |
| `schemas` | Next: Zod for editor document v1, upload requests, SEO |
| `database` | Postgres adapters, migration runner, generated row types |
| `storage-s3` | S3-compatible adapter |
| `media` | Worker logic (Sharp), validation |
| `editor`, `seo`, `ui`, `blocks`, `themes`, `hooks`, `sdk` | When first consumed |

## 7. Development log

- **2026-11-29 (1)**: Environment inspection, ADRs 0001-0007, first schema draft, steering and skills.
- **2026-11-29 (2)**: Owner revised direction to provider independence. Committed prior work on branch `architecture/provider-agnostic-core`. Added Apache-2.0 license. Made schema provider-neutral (own `users` table, `current_user_id()`, no Supabase schemas). Built `@nexus-cms/core`. Typecheck clean, 42 tests pass. Found and fixed two type errors via `tsc`. Added Compose stack, `.env.example`, CI, deployment guide, ADR-0008.
