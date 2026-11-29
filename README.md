# NEXUS CMS

Open-source, developer-first, SEO-first content management system. Runs locally on PostgreSQL and an S3-compatible server (SeaweedFS) with no cloud account, and deploys to Docker, a VPS, Cloudflare, AWS, or Supabase-backed infrastructure through provider interfaces.

**Status: foundation. There is no runnable application yet.** [PROJECT.md](PROJECT.md) lists exactly what is verified and what is not.

## What works today
`@nexus-cms/core` provides the provider ports and local adapters, with a contract test suite per port.

```sh
cd packages/core
node --test "test/**/*.test.ts"     # Node 22.18+, no install needed
```

## Planned local workflow (not yet functional end to end)
```sh
cp .env.example .env
pnpm install
pnpm infra:up        # Postgres + S3-compatible storage (add: docker compose --profile clamav up -d)
# then start the web app and worker (scripts arrive with apps/web)
```

## Documentation
- [Architecture and diagrams](docs/architecture.md)
- [Decision records](docs/adr), start with [ADR-0008](docs/adr/0008-provider-independence.md)
- [Deployment models](docs/deployment.md)
- [Database schema](database/migrations/20261129000001_foundation_schema.sql) (not yet executed)
- [Agent guidelines](AGENTS.md)

## License
Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
