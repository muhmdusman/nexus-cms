# AGENTS.md

Entry point for AI agents and humans working in this repository. Read this file first, then follow the reading order below for the area you are changing.

## 1. Reading order

1. **This file**: rules, where things live, how to verify.
2. [`PROJECT.md`](PROJECT.md): what is verified, decisions made during implementation, known gaps, roadmap, development log.
3. [`docs/README.md`](docs/README.md): index of the user and developer documentation.
4. The task-specific docs and skill from [section 4](#4-task-routing).
5. [`docs/adr/`](docs/adr): read the ADR before changing anything it decides.

`.kiro/steering/*.md` (stack, conventions, security rules) apply to every task. `.kiro/skills/*/SKILL.md` are checklists for one area.

## 2. Ground rules

1. Report real status. "Written" is not "working". Do not tick off anything that has not been run, and say which checks you ran.
2. Do not change the stack (see `.kiro/steering/tech.md`) without a new ADR in `docs/adr/`.
3. Every schema change is a new migration file. Never edit an applied migration; the runner refuses to start if you do.
4. Every tenant-owned table needs `organization_id`, `site_id` where site-owned, a composite FK to `sites(id, organization_id)`, RLS enabled, and a test in `database/tests/rls.sql`.
5. Server-side validation with Zod at every trust boundary. Never trust client role or tenant claims.
6. Secrets only via environment variables or a secrets manager. Privileged database access (service role) lives in server-only modules and must never be imported by client components.
7. No mock data in product code, no inert buttons, no fake integrations.
8. Add dependencies only with a stated reason in the PR description.
9. Business logic depends on ports from `@nexus-cms/core`, never on a provider SDK (ADR-0008). Only `packages/runtime` names concrete adapters.
10. Update `docs/` in the same change when behavior, configuration or routes change. Every statement there must match the code.

## 3. Repository map

| Path                             | What it is                                                                       | Docs                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `apps/web`                       | Next.js app: dashboard, editor UI, public sites, HTTP API v1, upload endpoints   | [architecture](docs/architecture.md), [api](docs/api.md)                |
| `apps/web/src/app`               | Routes (`dashboard/`, `s/[org]/[site]/`, `api/`, `auth/`, `robots.txt/`)         | [seo](docs/seo.md#public-urls)                                          |
| `apps/web/src/server`            | Server-only code: container access, sessions, API helpers, OpenAPI, origin check | [authentication](docs/authentication.md)                                |
| `apps/web/src/proxy.ts`          | CSP with per-request nonces                                                      | [architecture](docs/architecture.md#security-model)                     |
| `apps/web/e2e`                   | Playwright specs (11 files)                                                      | [local-development](docs/local-development.md#browser-tests-playwright) |
| `apps/worker`                    | Background worker: media, webhooks, schedules, cleanup                           | [architecture](docs/architecture.md#worker)                             |
| `packages/core`                  | Ports, dependency-free adapters, job worker, contract test suites                | [packages](docs/packages.md#nexus-cmscore)                              |
| `packages/adapter-*`             | PostgreSQL, S3, SMTP, OIDC adapters                                              | [customization](docs/customization.md#writing-an-adapter)               |
| `packages/runtime`               | `loadConfig` (env validation, production guards) and `createContainer`           | [configuration](docs/configuration.md)                                  |
| `packages/content`               | Domain services: sites, members, content, workflow, API keys, webhooks           | [content](docs/content.md)                                              |
| `packages/media`                 | Upload sessions and the processing pipeline                                      | [media](docs/media.md)                                                  |
| `packages/editor`                | Document schema v1, validator, renderer, Tiptap extensions, Markdown             | [editor](docs/editor.md)                                                |
| `packages/seo`                   | Analyzer, metadata, JSON-LD, sitemap, robots, redirects (pure functions)         | [seo](docs/seo.md)                                                      |
| `packages/blocks`                | Content and marketing blocks (`BLOCKS` registry)                                 | [customization](docs/customization.md#adding-a-block-type)              |
| `packages/themes`, `packages/ui` | Public-site themes; React component library                                      | [customization](docs/customization.md#themes)                           |
| `packages/sdk`                   | TypeScript client and webhook verification                                       | [api](docs/api.md#sdk)                                                  |
| `database/migrations`            | Ordered SQL migrations (`<timestamp>_<name>.sql`, currently 0001 to 0006)        | [database](docs/database.md)                                            |
| `database/tests/rls.sql`         | SQL tenant-isolation and permission tests                                        | [database](docs/database.md)                                            |
| `deployments/`                   | Provider notes: `aws/` (plan only), `supabase/` (draft)                          | [deployment](docs/deployment.md)                                        |
| `examples/`                      | `sdk-node`, `static-export`                                                      | [api](docs/api.md#sdk)                                                  |
| `.github/workflows`              | `ci.yml` (PRs, `main`, `ci/**`), `toolchain.yml` (`toolchain/**` only)           | [local-development](docs/local-development.md#toolchain-bundle)         |

## 4. Task routing

| Task                                          | Read first                                                                                 | Skill                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------- |
| Table, migration, RLS policy, permission      | ADR-0004, [database](docs/database.md), [migrations](docs/local-development.md#migrations) | `.kiro/skills/database-rls/SKILL.md`   |
| Sign-in, sessions, roles, invitations, OIDC   | [authentication](docs/authentication.md)                                                   | `.kiro/skills/database-rls/SKILL.md`   |
| Editor node, mark, toolbar, Markdown          | ADR-0003, [editor](docs/editor.md)                                                         | `.kiro/skills/editor/SKILL.md`         |
| New block type                                | [customization](docs/customization.md#adding-a-block-type)                                 | `.kiro/skills/editor/SKILL.md`         |
| Upload, scanning, variants, video, PDF        | ADR-0005, [media](docs/media.md)                                                           | `.kiro/skills/media-pipeline/SKILL.md` |
| Metadata, JSON-LD, sitemap, robots, redirects | [seo](docs/seo.md)                                                                         | `.kiro/skills/seo-engine/SKILL.md`     |
| UI component, skeleton, theme                 | [customization](docs/customization.md#themes)                                              | `.kiro/skills/ui-components/SKILL.md`  |
| Content type, workflow, scheduling, revisions | ADR-0006, ADR-0009, [content](docs/content.md)                                             | n/a                                    |
| HTTP API, API keys, webhooks, SDK             | ADR-0010, [api](docs/api.md)                                                               | n/a                                    |
| New provider adapter                          | ADR-0008, [customization](docs/customization.md#writing-an-adapter)                        | n/a                                    |
| Environment variable                          | [configuration](docs/configuration.md), `packages/runtime/src/config.ts`                   | n/a                                    |
| Docker, deployment, operations                | [deployment](docs/deployment.md), [troubleshooting](docs/troubleshooting.md)               | n/a                                    |

## 5. Ownership (logical agents)

| Agent     | Owns                                                | Skill file                             |
| --------- | --------------------------------------------------- | -------------------------------------- |
| Architect | ADRs, package boundaries, PROJECT.md                | n/a                                    |
| Data      | `database/`, `packages/adapter-postgres`, RLS tests | `.kiro/skills/database-rls/SKILL.md`   |
| Auth      | auth adapters, auth flows in `apps/web`             | `.kiro/skills/database-rls/SKILL.md`   |
| Editor    | `packages/editor`, `packages/blocks`                | `.kiro/skills/editor/SKILL.md`         |
| Media     | `packages/media`, `deployments/aws`                 | `.kiro/skills/media-pipeline/SKILL.md` |
| SEO       | `packages/seo`                                      | `.kiro/skills/seo-engine/SKILL.md`     |
| UI        | `packages/ui`, `packages/themes`                    | `.kiro/skills/ui-components/SKILL.md`  |
| QA        | node:test, Vitest, Playwright, CI                   | n/a                                    |
| Docs      | `docs/`, README files                               | n/a                                    |

When several agents work in parallel, each owns separate files; one coordinator owns shared files (`package.json`, lockfile, migrations, `PROJECT.md`) and integration.

## 6. Definition of done

Implementation exists, types pass, tests pass (including authorization-failure cases), error states handled, security implications noted, docs updated, integration verified. State which of these were actually run.

## 7. Commands and verification

```
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm format:check   # pnpm format fixes formatting
pnpm test          # every package; service suites skip without their service
pnpm build         # next build of the web app
pnpm infra:up      # starts Postgres and S3, creates buckets, applies migrations
pnpm db:migrate    # apply new migrations (non-destructive)
pnpm db:reset      # DESTROYS local data, then migrates
pnpm test:db       # SQL security tests
pnpm dev           # web app
pnpm worker        # background worker
pnpm e2e           # browser tests (app and worker running)
```

Service-backed suites and their `NEXUS_REQUIRE_*` flags are listed in [local development](docs/local-development.md#integration-suites-and-nexus_require_). Without the services, `pnpm test` reports them as skipped, not passed; say so in your report.

### Running checks in agent sandboxes

- Run each check in the foreground with a time limit, for example `timeout 600 pnpm typecheck < /dev/null`. Some sandboxes stop background processes when the command returns, and a check started with `&` or `nohup` can leave an empty log and look hung.
- Write logs inside the workspace (for example `../.logs/`), not `/tmp`, which some sandboxes deny.
- `pnpm -r --workspace-concurrency=2 typecheck` uses less memory than the default parallelism.
- Sandboxes that cannot reach npm or run Docker can use the toolchain bundle (`toolchain.yml`) described in [local development](docs/local-development.md#toolchain-bundle).

## 8. Branches and pull requests

- `main` is the only long-lived branch and holds all merged work. Branch from the latest `main`; open a PR into `main`. CI (`ci.yml`) runs on every PR.
- Commit messages follow Conventional Commits (`feat(scope): ...`, `fix: ...`, `docs: ...`, `test(e2e): ...`, `chore: ...`).
- Earlier PRs were squash-merged, so finished branches still show as "ahead of `main`" in git even though their content is in `main`. Compare file contents (`git diff main origin/<branch>`), not commit counts. See [PROJECT.md section 6](PROJECT.md#6-branches) for the state of every remote branch.
- Do not merge `architecture/provider-agnostic-core`, `feature/migration-runner`, `feature/smtp-and-members` or `toolchain/bundle` into `main`. They are older snapshots; merging them would delete newer code.

## 9. Keeping context current

- After a change lands, update `PROJECT.md`: the status tables, known gaps, and a dated line in the development log.
- New decisions go in a new ADR (`docs/adr/00NN-<topic>.md`) and in the index in `docs/README.md`.
- If a rule in this file, a steering file or a skill no longer matches the code, fix the document in the same PR.
- `PROJECT_COMPLETION.md` is the finished task tracker for the `feature/complete-cms` phase. Keep it as a record; start a new tracker for a new phase instead of editing it.
