# Installation

This guide gets NEXUS running on your machine and walks you through creating the first organization, website and post. For day-to-day development (tests, migrations, optional services) see [Local development](local-development.md). For servers see [Deployment](deployment.md).

## Requirements

- **Node.js 22.18 or newer.** The packages run TypeScript source directly with Node's built-in type stripping, which needs 22.18+.
- **pnpm**, selected through Corepack. `package.json` pins `pnpm@10.34.9`; `corepack enable` installs that version for you.
- **PostgreSQL 15 or newer** and an **S3-compatible object store**. The easiest way is Docker with Docker Compose, which starts PostgreSQL 17 and SeaweedFS for you. You can also bring your own (see [Without Docker](#without-docker)).
- Optional: **ffmpeg and ffprobe** on the worker's `PATH` for video uploads, and **ClamAV** for malware scanning.

No cloud account or API key is needed for local use.

## Quick start with Docker

```sh
git clone https://github.com/muhmdusman/nexus-cms.git
cd nexus-cms
corepack enable
pnpm install
cp .env.example .env
pnpm infra:up
```

`pnpm infra:up` does three things:

1. `docker compose up -d --wait postgres s3` starts PostgreSQL on `127.0.0.1:54322` and SeaweedFS (S3 API) on `127.0.0.1:8333`.
2. `docker compose run --rm s3-init` creates the private buckets `nexus-quarantine` and `nexus-processed` and allows browser `PUT` uploads to the quarantine bucket from `http://localhost:3000`.
3. `pnpm db:migrate` applies every file in `database/migrations`.

Then start the two processes, each in its own terminal:

```sh
pnpm dev       # web app on http://localhost:3000 (next dev)
pnpm worker    # background worker: media processing, webhooks, scheduled publishing
```

Uploads stay in "processing" until the worker runs. Scheduled publishing and webhooks also need it.

## First user, organization and website

1. Open http://localhost:3000 and choose **Create an account**. The password needs at least 12 characters.
2. `.env.example` sets `AUTH_REQUIRE_EMAIL_VERIFICATION=false`, so you are signed in right away. The verification email is printed to the `pnpm dev` terminal, because `EMAIL_DRIVER=console`.
3. The dashboard shows **Welcome to NEXUS CMS**. Enter an organization name and choose **Create organization**. You become its `ORGANIZATION_ADMIN`.
4. Under **Your websites**, enter a name in **New website** and choose **Create website**. Every new website gets the built-in content types (posts, pages, landing pages, authors, categories, tags) and default settings.
5. Open the website. Under **Content**, create a post. The editor saves automatically. Add an image from the toolbar or by typing `/image`.
6. Choose **Publish**. The public page is at `http://localhost:3000/s/<organization-slug>/<website-slug>/<post-slug>`. The slugs come from the names you typed (lowercase, hyphenated).

The site's home page is `/s/<organization-slug>/<website-slug>`, its sitemap is `.../sitemap.xml`, and its RSS feed is `.../feed.xml`.

To invite colleagues, open **Members** for the organization. Invitations are sent by email, so with console email the link appears in the server log. To get a real inbox locally, start Mailpit (see [Local development](local-development.md#mailpit)).

## Without Docker

Bring your own PostgreSQL 15+ and S3-compatible storage, then edit `.env`:

1. Create a database and a role. Set `DATABASE_URL`. The role that runs migrations needs to create extensions (`pgcrypto`, `citext`, `pg_trgm`), roles (`anon`, `authenticated`, `service_role`) and a schema. The app's role must be able to `SET ROLE` to those three roles. A superuser or the database owner on a fresh database works for local use.
2. Apply migrations: `pnpm db:migrate`.
3. Create two private buckets and set `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_QUARANTINE_BUCKET`, `S3_PROCESSED_BUCKET`. Allow `PUT` from your app origin in the quarantine bucket's CORS rules.

   For a single machine you can skip S3 and set `STORAGE_DRIVER=local-fs`. Files go to `.local-data/storage`. This driver is refused in production.

4. Run `pnpm dev` and `pnpm worker` as above.

Every variable is described in [Configuration](configuration.md).

## Running everything in containers

To try the built images instead of `pnpm dev`:

```sh
cp .env.example .env
docker compose --profile app up -d --build
```

This builds the `web` and `worker` targets of the `Dockerfile`, runs a one-shot `migrate` container, and starts the app on http://localhost:3000. You still need the buckets: run `docker compose run --rm s3-init` once. See [Deployment](deployment.md) for details.

## Stopping and resetting

```sh
pnpm infra:down   # docker compose down (keeps data volumes)
pnpm db:reset     # DELETES the local database volume, then starts Postgres and migrates
```
