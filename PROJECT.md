# NEXUS CMS: Project Plan and Status

Last updated: 2026-11-29. This file is the source of truth for status. Statuses are literal: "Written" means files exist and have not been executed.

## 1. Current status

| Area | Status |
| --- | --- |
| Monorepo scaffolding (pnpm workspace) | Written, not installed |
| Database schema `supabase/migrations/20261129000001_foundation_schema.sql` | Written, **not executed** (no Postgres in authoring sandbox) |
| ADRs 0001-0007 | Written |
| Architecture diagrams (`docs/architecture.md`) | Written |
| AWS CDK plan (`infrastructure/aws/README.md`) | Plan only, no CDK code |
| Steering and skills (`.kiro/`) | Written |
| Any application code (Next.js, packages, Lambda) | **Not started** |
| First vertical slice (section 6) | **Not started** |

## 2. Environment findings (verified 2026-11-29)

| Check | Result | Consequence |
| --- | --- | --- |
| Node | v22.23.4 | OK for Next.js, CDK, Lambda (Node 22 runtime). |
| pnpm | Binary present, but `pnpm -v` fails: corepack cannot reach registry.npmjs.org | Cannot install. |
| npm registry | `npm view react|next|zod|vitest` all return **403 (proxy policy)** | **Cannot install any dependency in this sandbox.** No build, typecheck, lint or test can run here. |
| web_fetch of docs sites | 403 for developers.cloudflare.com and github.com | Compatibility claims below come from search snippets, not full docs. |
| Postgres / psql | Not installed | SQL unverified. |
| Docker / podman | Fails (`conmon` missing) | No local Supabase stack. |
| `supabase` CLI, `cdk` | Not installed | Cannot run migrations or synth. |
| `aws` CLI | Installed, no credentials configured | Cannot deploy or test AWS. |
| Repo | Empty, `main`, no commits | Nothing to preserve. |

**Implication.** Everything marked "Definition of Done" needs a working toolchain. Until the registry is reachable, I can author code but cannot prove it works. Options: (a) allow-list registry.npmjs.org for the sandbox, (b) run CI in GitHub Actions and iterate on its results, (c) develop locally and use this session for review and authoring. I recommend (a) or (b) before any large code is written.

## 3. Feasibility analysis

| Requirement | Verdict | Notes |
| --- | --- | --- |
| Next.js on Cloudflare Workers | Feasible, **needs a spike** | See ADR-0002. |
| Supabase as sole backend, RLS tenancy | Feasible | Composite FKs enforce site/org consistency. |
| Presigned S3, SQS, Lambda + Sharp pipeline | Feasible | Sharp needs the linux-arm64/x64 binary bundled for Lambda. |
| Malware scanning in Lambda | Feasible with a decision | ClamAV in a container-image Lambda (up to 10 GB image, definitions refresh) or a managed scanner such as GuardDuty Malware Protection for S3. Decision deferred, see ADR-0005. |
| Archive-bomb and DOCX/XLSX/PPTX handling | Feasible | These are ZIP containers. Enforce entry count, expanded size and ratio limits before parsing. |
| Video transcoding | Feasible | MediaConvert job submitted from the worker, completion via EventBridge. Not in the first slice. |
| Cloudflare Workers calling AWS | Feasible | AWS SDK v3 runs on Workers with `nodejs_compat`. Presigning uses SigV4 and only needs a short-lived credential. |
| "No second hosting provider" | Tension | AWS (S3/CloudFront/Lambda) is required by the brief for files. Treat AWS as file infrastructure and Cloudflare as the only app host. Recorded in ADR-0001. |
| Whole spec in one pass | **Not feasible as a single step** | Milestone plan below. |

### Risks

1. **vinext maturity.** Cloudflare's own material reports roughly 94% API coverage, with Cache Components and Partial Prerendering incomplete. Sources: [vinext GitHub](https://github.com/cloudflare/vinext), [Cloudflare migration guide](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/). Mitigation: avoid `"use cache"` and PPR; run `npx vinext check` in the spike; keep OpenNext as fallback.
2. **Public reads of draft data.** Mitigated by design: anon can read only `content_versions` snapshots (migration, ADR-0006).
3. **Service role on the server.** Workers hold secrets as Worker secrets. Browser code never imports the admin client (enforced by package boundary and lint rule, see AGENTS.md).
4. **Unrun SQL.** Highest short-term risk. First action once Postgres is available: `supabase db reset` plus pgTAP RLS tests.

## 4. Decisions

| ADR | Title | Outcome |
| --- | --- | --- |
| [0001](docs/adr/0001-monorepo-and-hosting.md) | Monorepo, hosting split | pnpm + Turborepo; Cloudflare = app host, AWS = file pipeline |
| [0002](docs/adr/0002-cloudflare-nextjs-runtime.md) | Next.js on Cloudflare | vinext candidate, OpenNext fallback, gated by spike |
| [0003](docs/adr/0003-editor-tiptap.md) | Editor | **Tiptap** |
| [0004](docs/adr/0004-tenancy-and-rls.md) | Tenancy and RLS | org to site hierarchy, composite FKs, permission-table RBAC |
| [0005](docs/adr/0005-media-pipeline.md) | Media pipeline | Quarantine, SQS, Lambda, idempotent job table |
| [0006](docs/adr/0006-publishing-model.md) | Draft vs published | Immutable `content_versions` snapshots |
| [0007](docs/adr/0007-package-boundaries.md) | Package boundaries | Create packages only when first used |

### Decisions needing the owner

- **License.** I did not create `LICENSE`. Proposal: MIT for packages, or Apache-2.0 if you want an explicit patent grant. Tell me which.
- **Malware scanning approach** (ClamAV Lambda vs GuardDuty Malware Protection for S3). Affects cost and CDK shape.
- **Auth domain for Google OAuth** and the Cloudflare/AWS/Supabase accounts to target.

## 5. Package plan (created lazily, ADR-0007)

| Package | First needed in | Contents |
| --- | --- | --- |
| `schemas` | Slice | Zod: editor document v1, SEO, content type fields, media upload request |
| `database` | Slice | Generated Supabase types, typed query helpers |
| `auth` | Slice | Server/browser Supabase clients, session helpers, policy functions |
| `config` | Slice | tsconfig, eslint, prettier presets |
| `editor` | Slice | Tiptap setup, extensions, doc validation, safe renderer |
| `media` | Slice | Upload client, presign logic, variant config, worker core (pure, provider-independent) |
| `seo` | M4 (basic metadata in slice) | Metadata, JSON-LD, sitemap, analyzer |
| `ui` | Slice (minimal), M5 (full) | shadcn-style components, skeletons |
| `blocks` | M5 | Block schema + renderer + editor config |
| `themes`, `hooks`, `sdk` | M5/M6 | Created when a consumer exists |

## 6. First vertical slice (acceptance test)

A user signs in, creates a website, writes an article, uploads an image, sets SEO metadata, previews, publishes. The image passes through AWS processing and the published page uses the CloudFront asset.

Ordered steps, each with its own acceptance check:

1. Toolchain unblocked; `pnpm install` works. **Blocked.**
2. Migration applies; pgTAP tenant-isolation tests pass.
3. `packages/config`, `schemas`, `database`, `auth`.
4. `apps/web`: sign-up/in, create org and site (calls `create_organization`, `create_site`).
5. `packages/editor` plus article create/edit with autosave to `content_revisions`.
6. CDK stack deployed to a dev AWS account; presign endpoint; Lambda worker with unit tests (duplicate events, corrupt file, SVG with script, wrong magic bytes).
7. SEO form and `generateMetadata`.
8. Preview route (signed, non-cached) and `publish_entry`.
9. Public route reads `content_versions`, renders sanitized HTML, serves image from CloudFront.
10. Playwright e2e of the whole path.

## 7. Backlog by milestone

**M1 Foundation**: toolchain, workspace, CI (lint/typecheck/test), schema applied + RLS tests, auth (email, Google OAuth, verify, recovery), org/site creation, dashboard shell, Cloudflare deploy proof (`vinext check`, deploy a hello route using Supabase SSR cookies).

**M2 Content**: content types + field editor, entries CRUD, revisions, scheduling job (Supabase cron + `publish_entry`), duplication, archive/restore, relationships, search/filter, preview, publish hooks (webhooks with HMAC), Markdown import/export.

**M3 Media**: CDK stack, presign API, worker (validate, Sharp variants, checksums), status updates, cleanup of abandoned uploads (S3 lifecycle + job), CloudFront with OAC, signed URLs for private media, document metadata, video architecture (MediaConvert).

**M4 SEO**: `@nexus-cms/seo` metadata + JSON-LD validation, sitemap/index, robots, canonical checks, redirect middleware, analyzer, optional GSC/GA/Bing adapters.

**M5 UI**: `ui` package, skeletons, blocks, themes, Fumadocs site.

**M6 Production**: full test matrix, threat-model review, performance budget, self-host + deploy docs, example sites, release.

## 8. Development log

- **2026-11-29**: Inspected environment (section 2). Evaluated vinext and Tiptap vs Lexical via web search (full-page fetches blocked). Wrote ADRs, schema migration, steering, skills, CDK plan. Self-review of the SQL found and fixed two defects: anon could read draft columns via a `content_entries` policy, and the role-rank trigger would have blocked organization bootstrap. No code was executed.
