# NEXUS CMS

Open-source, developer-first, SEO-first content management system. It runs on your own machine with PostgreSQL and an S3-compatible store, needs no cloud account, and deploys to Docker, a VPS, Cloudflare, AWS or Supabase-backed infrastructure through provider interfaces (ports and adapters, see [ADR-0008](docs/adr/0008-provider-independence.md)).

**Status: early but working end to end.** You can create an account, a website and an article, upload an image that is validated, scanned and processed, preview the draft, and publish it. [PROJECT.md](PROJECT.md) says exactly what is verified and what is not.

## Quick start

Requirements: Node.js 22.18+, [pnpm](https://pnpm.io) (`corepack enable` selects the pinned version), Docker.

```sh
git clone https://github.com/muhmdusman/nexus-cms.git && cd nexus-cms
corepack enable
pnpm install
cp .env.example .env          # local development defaults, no accounts or keys needed
pnpm infra:up                 # PostgreSQL + S3-compatible storage (SeaweedFS), buckets created
pnpm dev                      # web app on http://localhost:3000
pnpm worker                   # second terminal: processes uploaded images
```

Open http://localhost:3000, create an account (email verification is off in development, and emails print to the server log), then follow the prompts: organization, website, article.

Optional services:

```sh
docker compose --profile clamav up -d clamav   # malware scanning; then set SCANNER_DRIVER=clamav in .env
docker compose --profile mail up -d mailpit    # local inbox at http://localhost:8025; set EMAIL_DRIVER=smtp, SMTP_URL=smtp://127.0.0.1:1025
docker compose --profile app up -d --build     # run web + worker in containers instead of pnpm dev
```

`pnpm infra:up` also applies database migrations. After pulling new migrations, run `pnpm db:migrate` (non-destructive; it records applied files with checksums and refuses to continue if an applied file was edited). `pnpm db:reset` deletes local data and starts clean.

## What is implemented

| Area | State |
| --- | --- |
| Accounts | Email and password, sessions, email verification, password reset (real SMTP supported), rate limiting. Google OAuth is not implemented yet. |
| Multi-tenancy | Organizations, sites, roles and permissions, enforced by PostgreSQL Row Level Security. Members page with email invitations, role changes and removal; the last admin is protected. |
| Content | Articles with a Tiptap editor, autosave, revisions, SEO fields, draft preview, publish and unpublish, immutable published snapshots. |
| Media | Presigned uploads to private quarantine, content sniffing, size and pixel limits, SVG guard, malware scan gate, Sharp variants (WebP and AVIF), originals kept private. |
| Public site | Server-rendered pages, canonical, Open Graph, JSON-LD (BlogPosting, BreadcrumbList), sitemap, robots.txt, responsive images. |
| Providers | PostgreSQL, S3-compatible storage (SeaweedFS locally, AWS S3 and R2 by configuration), Postgres queue, ClamAV, console email, local delivery. |

Not started: custom content types UI, tables and callouts in the editor, scheduled publishing, redirects manager, the `@nexus-cms/ui` package and block library, Cloudflare and AWS deployment code, SQS and GuardDuty adapters, documentation site. See the roadmap in [PROJECT.md](PROJECT.md).

## Repository layout

```
apps/web            Next.js app: dashboard, editor, preview, public site, API routes
apps/worker         Background worker (media processing)
packages/core       Ports (interfaces) and dependency-free local adapters, plus contract test suites
packages/adapter-postgres, adapter-s3   Provider adapters
packages/media      Upload sessions and the processing pipeline
packages/content    Organizations, articles, publishing, public reads
packages/editor     Document schema, safe renderer, Tiptap extensions
packages/seo        Metadata, JSON-LD, sitemap, robots
packages/runtime    Configuration and the composition root
database/           Migrations and SQL tests
deployments/        Optional provider-specific material (AWS plan, Supabase sync)
docs/               Architecture, ADRs, deployment models
```

## Testing

CI runs five jobs on every push: unit and contract tests with strict type checking; PostgreSQL and S3 integration tests with the SQL security tests; a Playwright acceptance test against a production build; the ClamAV adapter against a real daemon; and the same acceptance test against the Docker images.

```sh
pnpm typecheck && pnpm test       # unit tests (integration tests need the services from `pnpm infra:up`)
pnpm test:db                      # SQL tenant-isolation tests against the running database
pnpm e2e                          # browser acceptance test (app and worker must be running)
```

## Documentation

[Architecture](docs/architecture.md) · [Decisions](docs/adr) · [Deployment models](docs/deployment.md) · [Security policy](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
