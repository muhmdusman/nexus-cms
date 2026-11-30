# ADR-0001: Monorepo and hosting split

Status: Accepted; hosting split partly superseded by ADR-0008 (Cloudflare and AWS are optional deployment targets)

## Context

The brief requires a pnpm workspace, Cloudflare Workers for the app, Supabase as backend, and AWS for file infrastructure. It also says not to silently add a second hosting provider.

## Decision

- pnpm workspaces plus Turborepo. Turborepo is justified by task graph ordering (`schemas` before `database` before apps) and remote caching in CI.
- **Cloudflare Workers is the only application host.** Next.js, dashboard, public site, preview.
- **AWS is file infrastructure, not an app host.** S3, SQS, Lambda, CloudFront, MediaConvert, CloudWatch, deployed by CDK. Lambda runs only the media worker.
- Supabase Edge Functions are used only for database-adjacent jobs (scheduled publishing, webhook delivery), not for rendering.

## Consequences

Three platforms to operate. Each has a narrow job and a documented interface: Supabase (data/auth), AWS (bytes), Cloudflare (HTTP). The Worker holds short-lived AWS credentials only for presigning.
