---
inclusion: always
---

# NEXUS CMS: technology and conventions

Start with `AGENTS.md` (reading order, repository map, task routing). Read `PROJECT.md` for status and `docs/adr/` for decisions. ADR-0008 (provider independence) governs everything below.

## Principle

Business logic depends on ports from `@nexus-cms/core`, never on a provider SDK. Only a composition root names concrete adapters. Local development needs no cloud account.

## Stack

- App: Next.js (App Router, server actions), React 19, strict TypeScript, Tailwind CSS 4, Zod, Lucide icons. Components come from `@nexus-cms/ui` (Radix primitives through the `radix-ui` package, Tailwind classes, shadcn-style APIs). Forms are plain server-action forms; React Hook Form and TanStack Query are not used. Do not add them without a reason in the PR.
- Baseline runtime: Node server (`next start` / container). Cloudflare Workers is an optional target (vinext or OpenNext, ADR-0002).
- Database: PostgreSQL 15+ over the wire protocol (`pg`). Supabase is a possible host, not a dependency.
- Local infra: Docker Compose with Postgres, SeaweedFS (S3 API; MinIO is archived upstream), optional ClamAV. Sharp for images. Postgres-backed job queue.
- Optional adapters: AWS (S3, SQS, GuardDuty, CloudFront, MediaConvert), Cloudflare R2, Supabase Auth, SMTP, Redis.
- Editor: Tiptap (ADR-0003), MIT extensions only.
- Quality: `node:test` for most packages and `apps/web` unit tests, Vitest with Testing Library and axe-core for `packages/ui` and `packages/blocks`, Playwright (`apps/web/e2e`), ESLint (`eslint.config.mjs`), Prettier, GitHub Actions. Sentry and Fumadocs are planned and not yet in the codebase; docs are plain Markdown in `docs/`.
- License: Apache-2.0. New files need no header; `NOTICE` carries attribution.

## Conventions

- pnpm workspaces; packages `@nexus-cms/*`; ESM only.
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. No `any` without a comment.
- New port or adapter: add the interface, the adapter, and run the port's contract suite from `@nexus-cms/core/testing`.
- Validate input with Zod at every boundary. Errors are typed results or typed error classes; no swallowed exceptions; structured logs without PII or secrets.
- Migrations: new timestamped file in `database/migrations/` (`<timestamp>_<name>.sql`) that sorts after every existing one; never edit applied ones.
- Do not use `"use cache"`, Cache Components, or PPR until ADR-0002 is resolved.
- Dependencies: add only with a stated reason. The registry may be blocked in some sandboxes; prefer validating in CI over guessing.
