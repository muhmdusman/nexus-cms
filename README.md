# NEXUS CMS

Open-source content management system for developers and SEO-focused sites. It runs on your own machine or servers with PostgreSQL and any S3-compatible object store, and needs no cloud account. Providers sit behind interfaces (ports and adapters, [ADR-0008](docs/adr/0008-provider-independence.md)), so storage, email, scanning and the database host can be swapped by configuration.

Status: pre-release. What has been verified is listed in [PROJECT.md](PROJECT.md).

## Features

- **Accounts and teams:** email and password sign-in, email verification, password reset, optional OpenID Connect single sign-on, organizations with invitations, organization roles and per-site roles. Tenant isolation is enforced by PostgreSQL Row Level Security.
- **Content model:** posts, pages, landing pages, categories, tags and authors built in; custom content types with typed fields and references; one public address per entry with URL prefixes per type.
- **Workflow:** drafts, review requests, publish and unpublish, scheduled publishing and unpublishing, archive and restore, duplicate, revision history with restore, immutable published versions, automatic 301 redirects when a published address changes.
- **Editor:** Tiptap-based, with tables, callouts, code highlighting, images, video, file attachments, YouTube and Vimeo embeds, 12 marketing and content blocks, reusable blocks, a slash menu, Markdown import and export, autosave with conflict detection and local draft recovery.
- **Media:** direct uploads to private quarantine storage, content-based type detection, SVG and PDF safety checks, ClamAV scanning, WebP and AVIF image variants, H.264 video transcoding with ffmpeg, originals never public.
- **SEO:** content analyzer, metadata and Open Graph, JSON-LD (BlogPosting, WebPage, CollectionPage, Person, BreadcrumbList, FAQPage, WebSite, Organization), sitemaps, robots.txt with per-site rules, redirect manager, RSS feed.
- **Developers:** REST API with OpenAPI 3.1 for delivery and management, site-scoped API keys with scopes, signed webhooks with retries, a TypeScript SDK, four public-site themes with overrides.

Sites are served under `/s/<organization>/<website>`. Custom domains are not supported yet.

## Quick start

Requirements: Node.js 22.18+, pnpm through Corepack, Docker (or your own PostgreSQL 15+ and S3-compatible storage).

```sh
git clone https://github.com/muhmdusman/nexus-cms.git && cd nexus-cms
corepack enable
pnpm install
cp .env.example .env    # local development defaults
pnpm infra:up           # PostgreSQL + SeaweedFS, buckets, migrations
pnpm dev                # web app on http://localhost:3000
pnpm worker             # second terminal: media processing, webhooks, schedules
```

Open http://localhost:3000, create an account, then an organization, a website and a post. Emails (verification, invitations, password reset) are printed to the `pnpm dev` log until you configure SMTP. Details: [Installation](docs/installation.md).

## Documentation

- [Installation](docs/installation.md) · [Local development](docs/local-development.md) · [Configuration](docs/configuration.md)
- [Content](docs/content.md) · [Editor](docs/editor.md) · [Media](docs/media.md) · [SEO](docs/seo.md) · [Authentication](docs/authentication.md)
- [API](docs/api.md) · [Packages](docs/packages.md) · [Customization](docs/customization.md) · [Architecture](docs/architecture.md) · [Database](docs/database.md)
- [Deployment](docs/deployment.md) · [Troubleshooting](docs/troubleshooting.md) · [Decisions](docs/adr)

The full index is [docs/README.md](docs/README.md).

## Repository layout

```
apps/web                 Next.js app: dashboard, editor, public sites, HTTP API, media delivery
apps/worker              Background worker: media processing, webhooks, schedules, cleanup
packages/core            Ports, dependency-free adapters, job worker, contract test suites
packages/adapter-*       PostgreSQL, S3, SMTP and OIDC adapters
packages/runtime         Configuration and the composition root
packages/content         Domain services (sites, members, content, workflow, API keys, webhooks)
packages/media           Upload sessions and the processing pipeline
packages/editor          Document schema, renderer, Tiptap extensions, Markdown
packages/seo             Analyzer, metadata, JSON-LD, sitemap, robots, redirects
packages/blocks          Content and marketing blocks
packages/themes          Public-site themes
packages/ui              React component library
packages/sdk             TypeScript client and webhook verification
database/                Migrations and SQL security tests
deployments/             Provider-specific notes (AWS plan, Supabase draft)
examples/                SDK and static export examples
docs/                    Documentation and ADRs
```

## Testing

```sh
pnpm typecheck && pnpm test   # integration suites skip unless their services are configured
pnpm test:db                  # SQL tenant-isolation and permission tests
pnpm e2e                      # Playwright browser tests (app and worker running)
```

See [Local development](docs/local-development.md#tests) for running the database, S3, SMTP, ffmpeg and ClamAV suites.

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Security reports: [SECURITY.md](SECURITY.md).
