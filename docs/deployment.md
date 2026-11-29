# Deployment models

Every model runs the same application and the same ports (ADR-0008). Only the adapters selected by environment variables differ. "Status" says what has actually been run.

| # | Model | Database | Storage | Queue | Scanner | Delivery | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Fully local | Compose Postgres | Compose SeaweedFS (S3 API) | Postgres | Noop or ClamAV | App `/assets` | **Verified in CI** (production build and worker against Compose services) |
| 2 | Docker self-host | Postgres container or managed | Any S3-compatible server | Postgres | ClamAV | Reverse proxy in front of the app | **Images verified in CI** (`docker compose --profile app`). Production hardening guide not written |
| 3 | Traditional VPS | Postgres on host | Any S3-compatible server | Postgres | ClamAV | nginx or Caddy | Same artifacts as 2; systemd units and guide not written |
| 4 | Cloudflare | External Postgres via Hyperdrive or a pooler | R2 (S3 API) | Postgres | ClamAV service | Cloudflare CDN | Not started; gated by the vinext spike (ADR-0002) |
| 5 | AWS | RDS or Aurora Postgres | S3 | Postgres (SQS adapter planned) | ClamAV (GuardDuty adapter planned) | CloudFront | CDK plan only (`deployments/aws`). The S3 adapter already works with AWS by configuration |
| 6 | Supabase-backed | Supabase Postgres (connection string) | Any S3 API | Postgres | ClamAV | any | Works with the same schema; auth sync SQL drafted in `deployments/supabase`, unexecuted |

## Rules for all models
- The media worker is a separate process or function from the web app. It needs the database, both buckets, and a scanner.
- Quarantine storage is private in every model. Only `processed/` objects are deliverable.
- `NoopScanner` is refused when `NODE_ENV=production`. Production needs `clamav` or `guardduty`.
- Placeholder secrets from `.env.example` must be replaced. The app will refuse to start in production with them (to be implemented with the app's config loader).
- Database migrations in `database/migrations` apply with any Postgres 15+ runner. For Supabase, copy or link them into `supabase/migrations` and apply `deployments/supabase/sync_auth_users.sql`.
