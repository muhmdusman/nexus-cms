# @nexus-cms/web

The Next.js application: dashboard, entry editor, preview, public sites, `/robots.txt`, the HTTP API, upload endpoints and media delivery. It reads configuration from the repository root `.env` (`next.config.ts` loads it) through `@nexus-cms/runtime`.

```sh
pnpm dev                                     # from the root: next dev on http://localhost:3000
pnpm build                                   # next build
pnpm --filter @nexus-cms/web start           # next start (NODE_ENV=production; set NEXUS_ENV=development for local services)
pnpm --filter @nexus-cms/web test            # unit tests (node --test)
pnpm e2e                                     # Playwright, against a running app and worker
```

## Layout

| Path                                                                      | Contents                                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `src/app/dashboard`                                                       | Dashboard pages ([Content](../../docs/content.md#dashboard-pages))                   |
| `src/app/s/[org]/[site]`                                                  | Public sites, sitemap, RSS feed ([SEO](../../docs/seo.md))                           |
| `src/app/robots.txt`                                                      | App-wide robots.txt                                                                  |
| `src/app/api/v1`                                                          | HTTP API ([API](../../docs/api.md))                                                  |
| `src/app/api/uploads`, `src/app/api/storage/upload`                       | Upload sessions and the local-fs upload endpoint                                     |
| `src/app/api/media`, `src/app/assets`                                     | Member and public media delivery ([Media](../../docs/media.md#delivery-and-privacy)) |
| `src/app/api/health`                                                      | Health check (database)                                                              |
| `src/app/auth`, `src/app/sign-in`, `sign-up`, `forgot-password`, `invite` | Authentication pages and OIDC routes                                                 |
| `src/app/preview/[entryId]`                                               | Draft preview for members                                                            |
| `src/actions`                                                             | Server actions (validated with Zod)                                                  |
| `src/server`                                                              | Server-only helpers: container, session, API plumbing, OpenAPI document              |
| `src/components`                                                          | Dashboard, editor, media and public-site components                                  |
| `src/proxy.ts`                                                            | Content-Security-Policy with per-request nonces                                      |
| `e2e`                                                                     | Playwright specs and helpers                                                         |

Workspace packages are transpiled by Next.js (`transpilePackages`); `pg` and `sharp` stay external.

## Browser tests

`playwright.config.ts` uses `NEXUS_APP_URL` (default `http://localhost:3000`), one Chromium worker, and writes to `e2e-artifacts/`. Tests that read email need `MAILPIT_API_URL` and an app sending through Mailpit. Install the browser once with `pnpm --filter @nexus-cms/web exec playwright install chromium`. See [Local development](../../docs/local-development.md#browser-tests-playwright).
