# Configuration

NEXUS reads its configuration from environment variables. `packages/runtime/src/config.ts` validates them with Zod when the web app or the worker starts. If anything is wrong, the process stops with a `ConfigError` that lists every problem (see [Troubleshooting](troubleshooting.md#configuration-errors)).

- Copy `.env.example` to `.env` at the repository root. The web app (`apps/web/next.config.ts`) and the worker (`node --env-file-if-exists=../../.env`) both read that file. The migration script reads it too.
- Variables already set in the environment win over `.env`.
- The values in `.env.example` are local development defaults. Several of them are refused in production.

## When production rules apply

`NEXUS_ENV` decides which rules apply:

- If `NEXUS_ENV` is unset, it becomes `production` when `NODE_ENV=production`, and `development` otherwise.
- `next start` and the Docker images set `NODE_ENV=production`, so a normal deployment gets production rules without any extra setting.
- Set `NEXUS_ENV=development` to run a production build against local development services. CI does this for its browser tests, and the Compose `app` profile defaults to it (`NEXUS_ENV: ${NEXUS_ENV:-development}` in `docker-compose.yml`).

Do not set `NODE_ENV` in `.env`. Next.js sets it, and a stray value breaks `next build`.

## Application variables

Every variable that `config.ts` reads is listed below. "Production rule" means a check that only runs when `NEXUS_ENV=production`.

### App and secrets

| Variable               | Default                 | Allowed values                      | Production rule                                           |
| ---------------------- | ----------------------- | ----------------------------------- | --------------------------------------------------------- |
| `NODE_ENV`             | `development`           | `development`, `test`, `production` | Set by Next.js and Node. Decides the `NEXUS_ENV` default. |
| `NEXUS_ENV`            | derived from `NODE_ENV` | `development`, `production`         | n/a                                                       |
| `NEXUS_APP_URL`        | required                | an absolute URL                     | Must start with `https://`.                               |
| `NEXUS_SIGNING_SECRET` | required                | at least 32 characters              | Must not contain `dev-only` (the example value).          |
| `NEXUS_SECRETS_KEY`    | required                | exactly 64 hex characters           | Must not be all zeros (the example value).                |
| `DATABASE_URL`         | required                | a PostgreSQL connection string      | Must not contain `nexus_dev_password`.                    |

What they are used for:

- `NEXUS_APP_URL` is the public origin of the app. It builds email links (verification, reset, invitations), the OIDC redirect URI, canonical URLs, sitemap and RSS URLs, and the allowed `Origin` for upload endpoints. The session cookie gets `Secure` only when this URL uses `https://`.
- `NEXUS_SIGNING_SECRET` signs asset URLs (`/assets/...?exp&sig`) and, with `STORAGE_DRIVER=local-fs`, upload URLs. Generate one with `openssl rand -hex 32`.
- `NEXUS_SECRETS_KEY` is the AES-256-GCM key for secrets stored in the database (webhook signing secrets) and for the sealed OIDC state cookie. Generate one with `openssl rand -hex 32`. Changing it makes existing webhook secrets unreadable; delete and recreate those webhooks.
- `DATABASE_URL`: the connecting role must be able to `SET ROLE` to `anon`, `authenticated` and `service_role` (the first migration creates these roles). See [Database](database.md#how-the-app-connects).

### Authentication

| Variable                          | Default          | Allowed values            | Production rule |
| --------------------------------- | ---------------- | ------------------------- | --------------- |
| `AUTH_DRIVER`                     | `local`          | `local`                   | n/a             |
| `AUTH_REQUIRE_EMAIL_VERIFICATION` | `true`           | `true`, `false`, `1`, `0` | Must be true.   |
| `OIDC_ISSUER`                     | unset            | issuer URL                | n/a             |
| `OIDC_CLIENT_ID`                  | unset            | string                    | n/a             |
| `OIDC_CLIENT_SECRET`              | unset            | string                    | n/a             |
| `OIDC_DISPLAY_NAME`               | `single sign-on` | up to 40 characters       | n/a             |

- `.env.example` sets `AUTH_REQUIRE_EMAIL_VERIFICATION=false`, because console email only prints links to the log.
- OIDC sign-in is enabled when all three of `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` are set. Setting only one or two is an error in every environment. An empty value counts as unset.
- `OIDC_DISPLAY_NAME` appears on the button "Continue with {name}".
- See [Authentication](authentication.md#single-sign-on-oidc).

### Object storage

| Variable               | Default               | Allowed values            | Production rule                    |
| ---------------------- | --------------------- | ------------------------- | ---------------------------------- |
| `STORAGE_DRIVER`       | `s3`                  | `s3`, `local-fs`          | `local-fs` is refused.             |
| `LOCAL_STORAGE_DIR`    | `.local-data/storage` | path                      | n/a                                |
| `S3_ENDPOINT`          | unset                 | URL                       | n/a                                |
| `S3_PUBLIC_ENDPOINT`   | unset                 | URL                       | n/a                                |
| `S3_REGION`            | `us-east-1`           | string                    | n/a                                |
| `S3_FORCE_PATH_STYLE`  | `false`               | `true`, `false`, `1`, `0` | n/a                                |
| `S3_ACCESS_KEY_ID`     | unset                 | string                    | n/a                                |
| `S3_SECRET_ACCESS_KEY` | unset                 | string                    | Must not be `nexusdev-secret-key`. |
| `S3_QUARANTINE_BUCKET` | `nexus-quarantine`    | bucket name               | n/a                                |
| `S3_PROCESSED_BUCKET`  | `nexus-processed`     | bucket name               | n/a                                |

- With `STORAGE_DRIVER=s3`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` are required in every environment.
- `S3_ENDPOINT`: leave empty for AWS S3. Use `http://127.0.0.1:8333` for the Compose SeaweedFS server, or `https://<account>.r2.cloudflarestorage.com` for Cloudflare R2 (with `S3_REGION=auto`).
- `S3_PUBLIC_ENDPOINT` is the origin browsers use for direct uploads when it differs from `S3_ENDPOINT`, for example when the app reaches storage through a Docker-internal hostname. Presigned upload URLs are built for this origin, and the Content-Security-Policy `connect-src` allows it (falling back to `S3_ENDPOINT`).
- `S3_FORCE_PATH_STYLE=true` is needed for SeaweedFS and MinIO. Use `false` for AWS S3.
- Both buckets must be private. The quarantine bucket needs a CORS rule that allows `PUT` from `NEXUS_APP_URL`. The Compose `s3-init` service sets this up locally; see [Deployment](deployment.md#object-storage).
- `local-fs` keeps files under `LOCAL_STORAGE_DIR/quarantine` and `LOCAL_STORAGE_DIR/processed`. Browsers upload to `PUT /api/storage/upload` on the app with an HMAC-signed URL. It works on a single machine only, and the web app and the worker must share the directory.

### Jobs and worker

| Variable         | Default    | Allowed values       | Production rule |
| ---------------- | ---------- | -------------------- | --------------- |
| `QUEUE_DRIVER`   | `postgres` | `postgres`           | n/a             |
| `WORKER_POLL_MS` | `1000`     | integer 100 to 60000 | n/a             |

`WORKER_POLL_MS` is the delay between queue polls when the worker is idle.

### Malware scanning

| Variable         | Default     | Allowed values   | Production rule    |
| ---------------- | ----------- | ---------------- | ------------------ |
| `SCANNER_DRIVER` | `noop`      | `noop`, `clamav` | `noop` is refused. |
| `CLAMAV_HOST`    | `127.0.0.1` | host name        | n/a                |
| `CLAMAV_PORT`    | `3310`      | integer          | n/a                |

The ClamAV adapter streams each file to clamd with `INSTREAM`. Its size limit is the largest of the three upload limits below. clamd's own `StreamMaxLength` must be at least that large, otherwise larger files get a scanner error (see [Media](media.md#malware-scanning)).

### Email

| Variable       | Default                          | Allowed values                               | Production rule       |
| -------------- | -------------------------------- | -------------------------------------------- | --------------------- |
| `EMAIL_DRIVER` | `console`                        | `console`, `smtp`                            | `console` is refused. |
| `SMTP_URL`     | unset                            | `smtp://...` or `smtps://user:pass@host:465` | n/a                   |
| `EMAIL_FROM`   | `NEXUS CMS <no-reply@localhost>` | address, no line breaks                      | n/a                   |

- `SMTP_URL` is required when `EMAIL_DRIVER=smtp`, in every environment.
- `console` prints every email (verification, password reset, invitations) to the web server's log.

### Uploads and video

| Variable                    | Default               | Allowed values       | Production rule |
| --------------------------- | --------------------- | -------------------- | --------------- |
| `MAX_UPLOAD_BYTES`          | `26214400` (25 MiB)   | integer ≥ 1024       | n/a             |
| `MAX_VIDEO_UPLOAD_BYTES`    | `209715200` (200 MiB) | integer ≥ 1024       | n/a             |
| `MAX_DOCUMENT_UPLOAD_BYTES` | `26214400` (25 MiB)   | integer ≥ 1024       | n/a             |
| `MAX_VIDEO_SECONDS`         | `900`                 | integer 1 to 14400   | n/a             |
| `VIDEO_DRIVER`              | `ffmpeg`              | `ffmpeg`, `disabled` | n/a             |
| `FFMPEG_PATH`               | `ffmpeg`              | path or command name | n/a             |
| `FFPROBE_PATH`              | `ffprobe`             | path or command name | n/a             |

- `MAX_UPLOAD_BYTES` applies to images, `MAX_VIDEO_UPLOAD_BYTES` to videos, and `MAX_DOCUMENT_UPLOAD_BYTES` to PDFs.
- `VIDEO_DRIVER=disabled` refuses video uploads when the upload session is created. With `ffmpeg`, the worker needs `ffmpeg` and `ffprobe`; it logs a warning at startup if they are missing.

### Delivery, cache, rate limits, webhooks

| Variable                 | Default    | Allowed values            | Production rule |
| ------------------------ | ---------- | ------------------------- | --------------- |
| `DELIVERY_DRIVER`        | `local`    | `local`                   | n/a             |
| `CACHE_DRIVER`           | `memory`   | `memory`                  | n/a             |
| `RATE_LIMIT_DRIVER`      | `postgres` | `postgres`, `memory`      | n/a             |
| `WEBHOOK_ALLOW_INSECURE` | `false`    | `true`, `false`, `1`, `0` | Must be false.  |

- `DELIVERY_DRIVER=local`: the app serves processed files at `/assets/*`. Put a CDN in front of the app if you want one.
- `CACHE_DRIVER=memory` is a per-process cache.
- `RATE_LIMIT_DRIVER=postgres` stores counters in the `rate_limits` table, so every web instance shares them. `memory` only works for a single process.
- `WEBHOOK_ALLOW_INSECURE=true` lets webhooks use `http://` URLs and private or loopback addresses. Use it only for local testing.

## Variables outside `config.ts`

### Docker Compose only

`docker-compose.yml` reads these. The app itself does not.

| Variable            | Default              | Used for                                    |
| ------------------- | -------------------- | ------------------------------------------- |
| `POSTGRES_USER`     | `nexus`              | Postgres container user                     |
| `POSTGRES_PASSWORD` | `nexus_dev_password` | Postgres container password                 |
| `POSTGRES_DB`       | `nexus`              | Postgres database name                      |
| `POSTGRES_PORT`     | `54322`              | Host port for Postgres (bound to 127.0.0.1) |
| `S3_PORT`           | `8333`               | Host port for SeaweedFS S3                  |
| `MAILPIT_SMTP_PORT` | `1025`               | Host port for Mailpit SMTP                  |
| `MAILPIT_UI_PORT`   | `8025`               | Host port for the Mailpit web UI            |
| `CLAMAV_PORT`       | `3310`               | Host port for clamd (the app reads it too)  |

The `s3`, `s3-init`, `web` and `worker` services also read `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `S3_QUARANTINE_BUCKET`, `S3_PROCESSED_BUCKET`, `NEXUS_APP_URL`, `S3_PUBLIC_ENDPOINT` and `NEXUS_ENV`.

In the `app` profile, Compose overrides some values for the `web` and `worker` containers: `DATABASE_URL` points at the `postgres` service, `S3_ENDPOINT=http://s3:8333`, `S3_PUBLIC_ENDPOINT` defaults to `http://localhost:8333`, and `CLAMAV_HOST=clamav`.

### Migration command

`packages/adapter-postgres/src/migrate-cli.ts` (run by `pnpm db:migrate`):

| Variable               | Meaning                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `MIGRATE_DATABASE_URL` | Connection used for migrations. Falls back to `DATABASE_URL`. Use it to migrate with a more privileged role than the app uses. |
| `MIGRATIONS_DIR`       | Migration directory when none is passed as an argument. Default `database/migrations`.                                         |

### Docker image

The `web` image sets `NODE_ENV=production`, `PORT=3000` and `HOSTNAME=0.0.0.0`. The `worker` image sets `NODE_ENV=production`.

### Tests

These only affect test runs. See [Local development](local-development.md#tests).

| Variable                                                                                                     | Meaning                                                                                                      |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `NEXUS_REQUIRE_DB`, `NEXUS_REQUIRE_S3`, `NEXUS_REQUIRE_SMTP`, `NEXUS_REQUIRE_FFMPEG`, `NEXUS_REQUIRE_CLAMAV` | Set to `1` to make the matching integration suite fail, instead of skip, when its service is not configured. |
| `SMTP_TEST_URL`, `MAILPIT_API_URL`                                                                           | SMTP adapter tests and the browser tests that read email.                                                    |
| `CI`                                                                                                         | Playwright retries once and writes an HTML report.                                                           |
