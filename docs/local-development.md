# Local development

Start with [Installation](installation.md). This page covers the services, the two processes, tests and migrations.

## Services in Docker Compose

All ports bind to `127.0.0.1` only. Credentials in `docker-compose.yml` and `.env.example` are for local development.

| Service    | Image                      | Host port                 | Profile            | Purpose                                                       |
| ---------- | -------------------------- | ------------------------- | ------------------ | ------------------------------------------------------------- |
| `postgres` | `postgres:17-alpine`       | `54322` (`POSTGRES_PORT`) | default            | Database, job queue, rate limits                              |
| `s3`       | `chrislusf/seaweedfs:4.48` | `8333` (`S3_PORT`)        | default            | S3-compatible storage                                         |
| `s3-init`  | `amazon/aws-cli`           | none                      | default (one-shot) | Creates both buckets and the quarantine CORS rule, then exits |
| `mailpit`  | `axllent/mailpit`          | `1025` SMTP, `8025` UI    | `mail`             | Catches outgoing email                                        |
| `clamav`   | `clamav/clamav:stable`     | `3310` (`CLAMAV_PORT`)    | `clamav`           | Malware scanner                                               |
| `migrate`  | built `worker` target      | none                      | `app` (one-shot)   | Applies migrations                                            |
| `web`      | built `web` target         | `3000`                    | `app`              | The web app                                                   |
| `worker`   | built `worker` target      | none                      | `app`              | The worker                                                    |

Notes:

- SeaweedFS is configured with 256 MB volumes and at most 40 volumes (about 10 GB). Raise `-volume.max` in `docker-compose.yml` if you need more.
- The `s3-init` CORS rule allows `PUT` only from `NEXUS_APP_URL` (default `http://localhost:3000`). If you change the app URL, run `docker compose run --rm s3-init` again.

### Mailpit

```sh
docker compose --profile mail up -d mailpit
```

Then set in `.env`:

```
EMAIL_DRIVER=smtp
SMTP_URL=smtp://127.0.0.1:1025
```

Restart `pnpm dev`. Every email the app sends appears at http://localhost:8025. With email arriving, you can also set `AUTH_REQUIRE_EMAIL_VERIFICATION=true` to test the verification flow.

### ClamAV

```sh
docker compose --profile clamav up -d clamav
```

The first start downloads virus signatures and can take one to two minutes; the health check allows 120 seconds. Then set `SCANNER_DRIVER=clamav` (with the default `CLAMAV_HOST=127.0.0.1`, `CLAMAV_PORT=3310`) and restart the worker. The worker logs `malware scanning is DISABLED (SCANNER_DRIVER=noop): development only` while the noop scanner is active.

## Running the web app and the worker

```sh
pnpm dev      # pnpm --filter @nexus-cms/web dev  -> next dev on port 3000
pnpm worker   # pnpm --filter @nexus-cms/worker start -> node src/main.ts, reads ../../.env
```

Other useful commands:

```sh
pnpm build                                # next build for @nexus-cms/web
pnpm --filter @nexus-cms/web start        # serve the production build
pnpm --filter @nexus-cms/worker drain     # run due schedules, process every queued job, then exit
```

The worker logs one JSON object per line (`{"time":...,"service":"nexus-worker","level":...,"msg":...}`). See [Architecture](architecture.md#worker) for what it runs.

To transcode videos locally, install ffmpeg (it provides `ffprobe` too) or point `FFMPEG_PATH` and `FFPROBE_PATH` at the binaries. Without it, the worker logs `ffmpeg not found (...)` and video uploads are rejected. Set `VIDEO_DRIVER=disabled` to refuse them up front instead.

## Tests

```sh
pnpm typecheck    # tsc -p . in every package
pnpm test         # every package's tests (pnpm -r test)
pnpm test:db      # database/tests/rls.sql inside the Compose postgres container
pnpm e2e          # Playwright browser tests (the app and worker must be running)
pnpm lint         # eslint . (flat config in eslint.config.mjs)
pnpm format       # prettier --write .
pnpm format:check # prettier --check .
```

Lint and format configuration:

- **ESLint** uses the flat config `eslint.config.mjs` for the whole monorepo: the recommended JavaScript and `typescript-eslint` rules, React hooks rules for `.tsx` and browser-side packages, and the Next.js rules for `apps/web`. Type-aware checks are left to `pnpm typecheck`.
- **Prettier** uses `.prettierrc.json` (`printWidth` 160, double quotes, trailing commas, Markdown prose not rewrapped). `.prettierignore` excludes `node_modules`, `pnpm-lock.yaml`, build output, `e2e-artifacts`, `.local-data` and `database/migrations`. Run `pnpm format` before committing, or `prettier --write <files>` for the files you changed.

CI's core job runs `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm test` (every package; the database, S3, SMTP and ffmpeg suites skip there and run in the local-stack job), then builds the web app.

Test runners:

- `@nexus-cms/ui` and `@nexus-cms/blocks` use Vitest with jsdom (`vitest run`), including axe accessibility checks.
- Every other package, and the unit tests in `apps/web`, use Node's built-in runner (`node --test`). The database, S3, SMTP and media packages run with `--test-concurrency=1`.
- `apps/worker` has no tests of its own; its handlers are tested in `@nexus-cms/media` and `@nexus-cms/content`.

Run one package with a filter, for example `pnpm --filter @nexus-cms/content test`.

### Integration suites and `NEXUS_REQUIRE_*`

Some suites need a real service. When the service variable is not set, the suite registers a single skipped test (`skipped: set X to run`). When the matching `NEXUS_REQUIRE_*` variable is `1`, a missing service fails the run instead. CI sets the `NEXUS_REQUIRE_*` variables so a misconfigured job cannot pass silently.

| Suite                                                               | Service variable                                                                                               | Require flag           |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `@nexus-cms/adapter-postgres` (adapter contracts, migration runner) | `DATABASE_URL`                                                                                                 | `NEXUS_REQUIRE_DB`     |
| `@nexus-cms/content` (all service tests)                            | `DATABASE_URL`                                                                                                 | `NEXUS_REQUIRE_DB`     |
| `@nexus-cms/media` (Postgres end-to-end, library)                   | `DATABASE_URL`                                                                                                 | `NEXUS_REQUIRE_DB`     |
| `@nexus-cms/media` (video and PDF with ffmpeg)                      | `ffmpeg` on `PATH`                                                                                             | `NEXUS_REQUIRE_FFMPEG` |
| `@nexus-cms/adapter-s3`                                             | `S3_ENDPOINT` (plus `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, defaulting to the Compose values) | `NEXUS_REQUIRE_S3`     |
| `@nexus-cms/adapter-smtp`                                           | `SMTP_TEST_URL` and `MAILPIT_API_URL`                                                                          | `NEXUS_REQUIRE_SMTP`   |
| `@nexus-cms/core` (real ClamAV, EICAR detection)                    | `CLAMAV_HOST` (and `CLAMAV_PORT`)                                                                              | `NEXUS_REQUIRE_CLAMAV` |

With the Compose services running, the CI commands are:

```sh
export DATABASE_URL=postgresql://nexus:nexus_dev_password@127.0.0.1:54322/nexus
NEXUS_REQUIRE_DB=1 pnpm --filter @nexus-cms/adapter-postgres test
NEXUS_REQUIRE_DB=1 NEXUS_REQUIRE_FFMPEG=1 pnpm --filter @nexus-cms/media test
NEXUS_REQUIRE_DB=1 pnpm --filter @nexus-cms/content test
S3_ENDPOINT=http://127.0.0.1:8333 NEXUS_REQUIRE_S3=1 pnpm --filter @nexus-cms/adapter-s3 test
SMTP_TEST_URL=smtp://127.0.0.1:1025 MAILPIT_API_URL=http://127.0.0.1:8025 NEXUS_REQUIRE_SMTP=1 pnpm --filter @nexus-cms/adapter-smtp test
CLAMAV_HOST=127.0.0.1 NEXUS_REQUIRE_CLAMAV=1 pnpm --filter @nexus-cms/core test
```

The database tests create their own organizations and users. The migration runner tests create and drop throwaway databases, so the role in `DATABASE_URL` needs `CREATEDB` (the Compose superuser has it).

### SQL security tests

`database/tests/rls.sql` checks tenant isolation, role escalation, publish and unpublish permissions, media visibility, invitations, member management and the public read functions. It runs in one transaction that ends with `rollback`, so it leaves no data, and it prints `ALL DATABASE TESTS PASSED` at the end. It needs a superuser connection.

```sh
pnpm test:db
# or against any database:
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/tests/rls.sql
```

### Browser tests (Playwright)

The tests are in `apps/web/e2e`. The config (`apps/web/playwright.config.ts`) does not start the app, so run the web app and the worker first.

- Base URL: `NEXUS_APP_URL`, or `http://localhost:3000`.
- One Chromium project, one worker, 120 s test timeout.
- Output goes to `apps/web/e2e-artifacts/` (results, and an HTML report when `CI` is set).
- Tests that read email (members, password reset) are skipped unless `MAILPIT_API_URL` is set and the app sends through Mailpit.

CI runs the tests against a production build:

```sh
docker compose --profile mail up -d mailpit
pnpm --filter @nexus-cms/web exec playwright install chromium
pnpm build
NEXUS_ENV=development EMAIL_DRIVER=smtp SMTP_URL=smtp://127.0.0.1:1025 pnpm --filter @nexus-cms/web start &
NEXUS_ENV=development EMAIL_DRIVER=smtp SMTP_URL=smtp://127.0.0.1:1025 pnpm worker &
MAILPIT_API_URL=http://127.0.0.1:8025 pnpm e2e
```

`NEXUS_ENV=development` is needed because `next start` sets `NODE_ENV=production`, and production rules refuse the example secrets.

## Migrations

Schema changes live in `database/migrations` as plain SQL files named `<timestamp>_<description>.sql` (8 to 14 digits, then lowercase letters, digits and underscores), for example `20261129000006_cms_model.sql`. The runner (`packages/adapter-postgres/src/migrate.ts`):

- records applied files in `public.schema_migrations` with a SHA-256 checksum of the file (line endings normalized),
- takes a PostgreSQL advisory lock, so two runners cannot apply at the same time,
- applies each pending file in its own transaction and rolls it back on error (`migration <file> failed and was rolled back: ...`),
- prints `database is up to date (N migrations applied)` when there is nothing to do, or `applied N migration(s)`.

Workflow for a schema change:

1. Add a new file with a timestamp later than every existing one. The runner applies files in name order and does not warn about a new file that sorts before an applied one.
2. Every new table needs Row Level Security, `organization_id` (and `site_id` for site-owned data) with the composite foreign key to `sites(id, organization_id)`, and tests in `database/tests/rls.sql`. See [Database](database.md).
3. Run `pnpm db:migrate`, then `pnpm test:db`.

**Never edit a migration that has been applied anywhere.** The runner refuses to continue if an applied file changed:

```
migration <version> was modified after it was applied. Applied migrations are immutable: revert the change and add a new migration.
```

It also refuses if an applied file was deleted (`database has migration <version> but the file is missing from <dir>`). To change something, write a new migration. During local experiments you can start over with `pnpm db:reset`, which deletes the local database volume.

## Toolchain bundle

`.github/workflows/toolchain.yml` runs on pushes to `toolchain/**` branches. It produces artifacts with installed `node_modules`, portable PostgreSQL 17, SeaweedFS, Mailpit, static ffmpeg and Playwright Chromium, plus a regenerated lockfile. It exists for environments that cannot reach package registries or run Docker. Regular development does not need it.
