# NEXUS CMS documentation

## Getting started

- [Installation](installation.md): requirements, quick start, first organization, website and post
- [Local development](local-development.md): Compose services, running the app and worker, tests, migrations
- [Configuration](configuration.md): every environment variable, defaults and production rules

## Using NEXUS

- [Content](content.md): content types, fields, relations, workflow, revisions, slugs and redirects, reusable blocks, site settings
- [Editor](editor.md): document format, toolbar, slash commands, embeds, Markdown, autosave and recovery
- [Media](media.md): upload pipeline, scanning, image and video processing, PDFs, delivery and deletion
- [SEO](seo.md): public URLs, metadata, analyzer, JSON-LD, sitemap, robots.txt, redirects, RSS
- [Authentication](authentication.md): accounts, sessions, email flows, single sign-on, roles, invitations, API keys

## Developers

- [API](api.md): HTTP API, rate limits, errors, endpoints, webhooks, SDK
- [Packages](packages.md): what each package exports
- [Customization](customization.md): themes, new block types, new content types, writing adapters
- [Architecture](architecture.md): processes, packages, ports and adapters, request flows, worker, security model
- [Database](database.md): tables, Row Level Security, roles and permissions, SQL functions

## Operations

- [Deployment](deployment.md): Docker images, Compose, production checklist, reverse proxy, scaling, backups, upgrades
- [Troubleshooting](troubleshooting.md): error messages and what to do about them

## Decisions

Architecture decision records are in [adr/](adr):

| ADR                                               | Title                                                  |
| ------------------------------------------------- | ------------------------------------------------------ |
| [0001](adr/0001-monorepo-and-hosting.md)          | Monorepo and hosting split                             |
| [0002](adr/0002-cloudflare-nextjs-runtime.md)     | Next.js runtime on Cloudflare                          |
| [0003](adr/0003-editor-tiptap.md)                 | Editor framework is Tiptap                             |
| [0004](adr/0004-tenancy-and-rls.md)               | Tenancy model and RLS                                  |
| [0005](adr/0005-media-pipeline.md)                | Media pipeline                                         |
| [0006](adr/0006-publishing-model.md)              | Draft vs published                                     |
| [0007](adr/0007-package-boundaries.md)            | Package boundaries                                     |
| [0008](adr/0008-provider-independence.md)         | Infrastructure independence through ports and adapters |
| [0009](adr/0009-cms-content-model-and-routing.md) | Content model, routing and workflow                    |
| [0010](adr/0010-api-keys-and-webhooks.md)         | HTTP API keys and webhooks                             |

## For contributors and AI agents

- [AGENTS.md](../AGENTS.md): reading order, ground rules, repository map, task routing, verification commands, branch rules
- [PROJECT.md](../PROJECT.md): verified status, decisions, known gaps, roadmap, branch state, development log
- `.kiro/steering/`: stack, conventions and security rules that apply to every change
- `.kiro/skills/`: checklists for database and RLS, editor, media pipeline, SEO and UI work

Project status and known gaps: [PROJECT.md](../PROJECT.md). Security policy: [SECURITY.md](../SECURITY.md). Contributing: [CONTRIBUTING.md](../CONTRIBUTING.md).
