# Deployment models

Every model runs the same application and the same ports (ADR-0008). Only the adapters selected by environment variables differ. Nothing here has been deployed yet; "Status" says what exists.

| # | Model | Database | Storage | Queue | Scanner | Delivery | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Fully local | Compose Postgres | Compose SeaweedFS (S3 API) | Postgres | Noop or ClamAV | App `/assets` | Compose and `.env.example` written; app not yet built |
| 2 | Docker self-host | Postgres container or managed | any S3-compatible server | Postgres | ClamAV | Reverse proxy or CDN URL | Not started (needs `Dockerfile` for web and worker) |
| 3 | Traditional VPS | Postgres on host | any S3-compatible server | Postgres | ClamAV | nginx/Caddy in front | Not started (systemd units and a guide) |
| 4 | Cloudflare | External Postgres via Hyperdrive or a pooler | R2 | Postgres or Cloudflare Queues adapter | ClamAV service or GuardDuty | Cloudflare CDN | Not started; gated by the vinext spike (ADR-0002) |
| 5 | AWS | RDS/Aurora Postgres | S3 | SQS | GuardDuty or ClamAV | CloudFront | CDK plan only (`deployments/aws`) |
| 6 | Supabase-backed | Supabase Postgres (connection string) | Any S3 API (Supabase Storage is not used) | Postgres | ClamAV or GuardDuty | any | Auth sync SQL drafted (`deployments/supabase`) |

## Rules for all models
- The media worker is a separate process or function from the web app. It needs the database, both buckets, and a scanner.
- Quarantine storage is private in every model. Only `processed/` objects are deliverable.
- `NoopScanner` is refused when `NODE_ENV=production`. Production needs `clamav` or `guardduty`.
- Placeholder secrets from `.env.example` must be replaced. The app will refuse to start in production with them (to be implemented with the app's config loader).
- Database migrations in `database/migrations` apply with any Postgres 15+ runner. For Supabase, copy or link them into `supabase/migrations` and apply `deployments/supabase/sync_auth_users.sql`.
