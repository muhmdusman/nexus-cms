---
inclusion: always
---
# NEXUS CMS: technology and conventions

Read `PROJECT.md` for status and `docs/adr/` for decisions.

## Fixed stack (change only via a new ADR)
- Frontend: Next.js, React, strict TypeScript, Tailwind, shadcn/ui + Radix, TanStack Query (server-state only), React Hook Form, Zod, Lucide.
- Host: Cloudflare Workers (vinext candidate, OpenNext fallback, see ADR-0002). No second app host.
- Backend: Supabase (Postgres, Auth, Edge Functions, Realtime, RLS, migrations). No Payload, Firebase, Clerk, or custom Express server.
- Files: AWS S3, SQS, Lambda, CloudFront, MediaConvert, CloudWatch; AWS SDK v3; Sharp; CDK in TypeScript.
- Editor: Tiptap (ADR-0003).
- Quality: Vitest, Playwright, ESLint, Prettier, GitHub Actions, Sentry, Fumadocs.

## Conventions
- pnpm workspaces; packages scoped `@nexus-cms/*`; ESM only.
- `strict: true`, `noUncheckedIndexedAccess: true`; no `any` without a comment.
- Validate input with Zod at every boundary (server actions, route handlers, Lambda events, webhooks).
- Prefer Server Components; add `"use client"` only for interactivity. Never import the editor into public pages.
- Errors: typed result or typed error classes; no swallowed exceptions; structured JSON logs without PII or secrets.
- Migrations: new timestamped file in `supabase/migrations/`; never edit applied ones.
- Do not use `"use cache"`, Cache Components, or PPR until ADR-0002 is resolved.
