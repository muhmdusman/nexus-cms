# Deployment

NEXUS runs as two Node.js processes, the **web app** and the **worker**, with PostgreSQL 15+ and S3-compatible object storage. Every deployment model uses the same code; only environment variables differ ([ADR-0008](adr/0008-provider-independence.md)). All settings are in [Configuration](configuration.md).

## Deployment models

"Status" says what has actually been run.

| Model                  | Database                               | Storage                     | Scanner        | Status                                                                                             |
| ---------------------- | -------------------------------------- | --------------------------- | -------------- | -------------------------------------------------------------------------------------------------- |
| Fully local            | Compose Postgres                       | Compose SeaweedFS           | noop or ClamAV | Run in CI (production build and worker against the Compose services)                               |
| Docker self-host       | Postgres container or managed Postgres | any S3-compatible store     | ClamAV         | Images run in CI with `docker compose --profile app` and the browser acceptance test               |
| VPS without containers | Postgres on the host                   | any S3-compatible store     | ClamAV         | Same artifacts as Docker; no systemd units or guide in the repository                              |
| AWS                    | RDS or Aurora Postgres                 | S3 (works by configuration) | ClamAV         | Infrastructure code not written; plan in `deployments/aws/README.md`                               |
| Cloudflare             | external Postgres                      | R2 (works by configuration) | ClamAV         | Not started; the Node runtime question is open ([ADR-0002](adr/0002-cloudflare-nextjs-runtime.md)) |
| Supabase as database   | Supabase Postgres (connection string)  | any S3 API                  | ClamAV         | Schema is compatible; `deployments/supabase/sync_auth_users.sql` is a draft and has not been run   |

## Docker images

The `Dockerfile` has two targets, both based on `node:22-bookworm-slim` and running as the `node` user:

```sh
docker build --target web    -t nexus-web .
docker build --target worker -t nexus-worker .
```

| Target   | Command                              | Notes                                                                                       |
| -------- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `web`    | `pnpm --filter @nexus-cms/web start` | `NODE_ENV=production`, listens on `0.0.0.0:3000`, health check `GET /api/health` every 15 s |
| `worker` | `node apps/worker/src/main.ts`       | `NODE_ENV=production`, includes Debian's `ffmpeg` and `ffprobe`                             |

The migration runner is in the `worker` image: `node packages/adapter-postgres/src/migrate-cli.ts database/migrations`.

No configuration is baked into the images. `.env` and `.env.*` are excluded from the build context.

## Docker Compose (`app` profile)

```sh
cp .env.example .env          # then edit for your environment
docker compose up -d --wait postgres s3
docker compose run --rm s3-init
docker compose --profile app up -d --build
```

The `app` profile adds:

- `migrate`: one-shot, applies pending migrations, then exits. `web` and `worker` start only after it succeeds.
- `web`: on `127.0.0.1:3000`.
- `worker`.

Both app containers read `.env` and get `DATABASE_URL` (pointing at the `postgres` service), `S3_ENDPOINT=http://s3:8333`, `S3_PUBLIC_ENDPOINT` (default `http://localhost:8333`, because browsers upload straight to storage) and `CLAMAV_HOST=clamav`. `NEXUS_ENV` defaults to `development` in this profile so the example `.env` works. **For production, set `NEXUS_ENV=production` and real secrets.** The app then refuses example values.

All Compose ports bind to `127.0.0.1`. Put a reverse proxy in front for outside access.

## Production checklist

`loadConfig` stops the app with a list of problems if any of the first group is wrong (when `NEXUS_ENV=production`, which is the default under `NODE_ENV=production`).

Enforced at startup:

- [ ] `NEXUS_APP_URL` is the public `https://` origin.
- [ ] `NEXUS_SIGNING_SECRET` is your own value (`openssl rand -hex 32`).
- [ ] `NEXUS_SECRETS_KEY` is your own 64-hex-character key (`openssl rand -hex 32`). Back it up: webhook secrets cannot be decrypted without it.
- [ ] `DATABASE_URL` does not use the example password.
- [ ] `S3_SECRET_ACCESS_KEY` is not the example value; `STORAGE_DRIVER=s3`.
- [ ] `SCANNER_DRIVER=clamav` with a reachable clamd.
- [ ] `EMAIL_DRIVER=smtp` with a working `SMTP_URL` and a real `EMAIL_FROM`.
- [ ] `AUTH_REQUIRE_EMAIL_VERIFICATION=true` (or unset).
- [ ] `WEBHOOK_ALLOW_INSECURE` is false (or unset).

Not enforced, but needed:

- [ ] Both buckets are private. The quarantine bucket's CORS allows `PUT` from `NEXUS_APP_URL` only, with `AllowedHeaders: *`.
- [ ] Browsers can reach the storage endpoint used in presigned URLs (`S3_PUBLIC_ENDPOINT` or `S3_ENDPOINT`) over https.
- [ ] clamd's `StreamMaxLength` is at least the largest upload limit (the default 25 MB is below the 200 MiB video default).
- [ ] The worker is running (at least one instance), with ffmpeg if you accept videos.
- [ ] The reverse proxy sets `X-Forwarded-For` (rate limits and audit use it) and overwrites any value sent by clients.
- [ ] `RATE_LIMIT_DRIVER=postgres` (the default) if you run more than one web instance.
- [ ] Database backups and bucket backups are configured.

## Database

- Run migrations before starting new app versions: `pnpm db:migrate`, or the `migrate` command in the worker image. Set `MIGRATE_DATABASE_URL` if migrations should use a more privileged role than the app.
- The first migration creates the extensions `pgcrypto`, `citext`, `pg_trgm`, the schema `private` and the roles `anon`, `authenticated` and `service_role` (with `BYPASSRLS`) if they do not exist. Creating a `BYPASSRLS` role needs a superuser or a role that has `BYPASSRLS` itself; on managed databases that do not allow this, create the three roles beforehand.
- The app's role (in `DATABASE_URL`) must be a member of `anon`, `authenticated` and `service_role` so it can `SET ROLE`, for example `GRANT anon, authenticated, service_role TO nexus_app;`. It does not need to own the tables.
- Each web instance opens up to 10 connections (pool size in `createContainer`), and so does each worker. Size `max_connections` or a pooler accordingly. The app sets role and claims with `SET LOCAL` inside each transaction, so a transaction-mode pooler is compatible in principle; this has not been tested. Run migrations over a direct connection: the runner holds a session-level advisory lock.

## Object storage

| Provider                | Settings                                                                   |
| ----------------------- | -------------------------------------------------------------------------- |
| AWS S3                  | `S3_ENDPOINT` empty, `S3_REGION=<region>`, `S3_FORCE_PATH_STYLE=false`     |
| Cloudflare R2           | `S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`, `S3_REGION=auto` |
| SeaweedFS, MinIO, other | `S3_ENDPOINT=<url>`, `S3_FORCE_PATH_STYLE=true`                            |

The credentials need read, write, delete and list on both buckets. The app never makes objects public; public files are served by the app at `/assets/...`. A CDN can cache those responses (`Cache-Control: public, max-age=86400`).

## Reverse proxy and HTTPS

Terminate TLS at a reverse proxy (nginx, Caddy, a load balancer) and forward to the web app on port 3000. Example for Caddy:

```
cms.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
  client_max_body_size 4m;   # JSON API bodies are at most 2 MiB; file uploads go to storage, not the app
}
```

With `STORAGE_DRIVER=local-fs` (development only), uploads go through the app, so the body size limit must allow your upload limits.

The app sets the session cookie `Secure` and the CSP `upgrade-insecure-requests` when `NEXUS_APP_URL` starts with `https://`. It does not send `Strict-Transport-Security`; add it at the proxy if you want HSTS.

## Scaling

- **Web:** stateless; run several instances behind the proxy. Keep `RATE_LIMIT_DRIVER=postgres` so limits are shared. The in-memory cache is per process. Public pages are rendered per request, so cache them at a CDN or the proxy if traffic is high; the delivery API already sends `s-maxage=60`.
- **Worker:** run as many as you need. Jobs are leased for 60 seconds and claimed atomically; schedules use `SKIP LOCKED`. The worker renews the leases of its current batch every 20 seconds while handlers run, so a video transcode that takes longer than 60 seconds is not picked up by a second worker. Videos are transcoded with 2 ffmpeg threads per job, and a worker processes one job at a time. Prefer a few workers with enough CPU over many small ones if you process long videos.
- **Health:** `GET /api/health` checks the database. The worker has no HTTP endpoint; monitor its JSON logs and the `background_jobs` table (jobs in status `dead` have failed permanently).

## Backups

- **PostgreSQL** holds all content, users, settings, sessions and the job queue. Use `pg_dump` or your provider's snapshots, and test restores.
- **Processed bucket** holds every original and variant. Enable versioning or replication. The quarantine bucket holds only in-flight uploads.
- **Secrets:** keep `NEXUS_SECRETS_KEY` and `NEXUS_SIGNING_SECRET` with the backups. Without `NEXUS_SECRETS_KEY`, webhook secrets are lost (recreate the webhooks). Changing `NEXUS_SIGNING_SECRET` only invalidates outstanding signed URLs.

Restore the database and the bucket from the same point in time if you can. Orphaned files (in the bucket but not in the database) older than 24 hours are removed by the worker.

## Upgrades

1. Read the changes, especially new migrations in `database/migrations` and new variables in `.env.example`.
2. Back up the database.
3. Build or pull the new images.
4. Run migrations (`docker compose --profile app run --rm migrate`, or `pnpm db:migrate`). The runner applies only new files, each in its own transaction, under an advisory lock, and refuses to run if an applied migration was modified.
5. Restart the worker and the web app. Migrations are written to be compatible with the previous app version where possible, but there is no formal guarantee yet; for zero-downtime upgrades, check each new migration.

## Supabase

Use Supabase as a PostgreSQL host by setting `DATABASE_URL` to its connection string. The roles `anon`, `authenticated` and `service_role` already exist there, and `private.current_user_id()` reads the same claims PostgREST sets. NEXUS keeps its own `users` table and does not use Supabase Auth or Storage. `deployments/supabase/sync_auth_users.sql` is a draft for syncing Supabase Auth users into `public.users`; it has not been run.
