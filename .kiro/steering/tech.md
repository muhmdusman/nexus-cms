---
inclusion: always
---

# NEXUS CMS: technology and conventions

Read `PROJECT.md` for status and `docs/adr/` for decisions. ADR-0008 (provider independence) governs everything below.

## Principle

Business logic depends on ports from `@nexus-cms/core`, never on a provider SDK. Only a composition root names concrete adapters. Local development needs no cloud account.

## Stack

- App: Next.js, React, strict TypeScript, Tailwind, shadcn/ui + Radix, React Hook Form, Zod, Lucide, TanStack Query for server state only.
- Baseline runtime: Node server (`next start` / container). Cloudflare Workers is an optional target (vinext or OpenNext, ADR-0002).
- Database: PostgreSQL 15+ over the wire protocol (`pg`). Supabase is a possible host, not a dependency.
- Local infra: Docker Compose with Postgres, SeaweedFS (S3 API; MinIO is archived upstream), optional ClamAV. Sharp for images. Postgres-backed job queue.
- Optional adapters: AWS (S3, SQS, GuardDuty, CloudFront, MediaConvert), Cloudflare R2, Supabase Auth, SMTP, Redis.
- Editor: Tiptap (ADR-0003), MIT extensions only.
- Quality: `node:test` for dependency-free core, Vitest for app and UI packages, Playwright, ESLint, Prettier, GitHub Actions, Sentry (optional), Fumadocs.
- License: Apache-2.0. New files need no header; `NOTICE` carries attribution.

## Conventions

- pnpm workspaces; packages `@nexus-cms/*`; ESM only.
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. No `any` without a comment.
- New port or adapter: add the interface, the adapter, and run the port's contract suite from `@nexus-cms/core/testing`.
- Validate input with Zod at every boundary. Errors are typed results or typed error classes; no swallowed exceptions; structured logs without PII or secrets.
- Migrations: new timestamped file in `database/migrations/`; never edit applied ones.
- Do not use `"use cache"`, Cache Components, or PPR until ADR-0002 is resolved.
- Dependencies: add only with a stated reason. The registry may be blocked in some sandboxes; prefer validating in CI over guessing.
