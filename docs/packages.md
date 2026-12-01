# Packages

All packages are ES modules published from TypeScript source (`exports` point at `src/*.ts`), require Node 22.18+, and are licensed Apache-2.0. Inside the monorepo, depend on them with `"@nexus-cms/<name>": "workspace:*"`. How they fit together is in [Architecture](architecture.md#packages).

| Package                       | Entry points                   | README                                                              |
| ----------------------------- | ------------------------------ | ------------------------------------------------------------------- |
| `@nexus-cms/core`             | `.`, `./testing`               | [packages/core](../packages/core/README.md)                         |
| `@nexus-cms/adapter-postgres` | `.`                            | [packages/adapter-postgres](../packages/adapter-postgres/README.md) |
| `@nexus-cms/adapter-s3`       | `.`                            | [packages/adapter-s3](../packages/adapter-s3/README.md)             |
| `@nexus-cms/adapter-smtp`     | `.`                            | [packages/adapter-smtp](../packages/adapter-smtp/README.md)         |
| `@nexus-cms/adapter-oidc`     | `.`                            | [packages/adapter-oidc](../packages/adapter-oidc/README.md)         |
| `@nexus-cms/runtime`          | `.`                            | [packages/runtime](../packages/runtime/README.md)                   |
| `@nexus-cms/content`          | `.`                            | [packages/content](../packages/content/README.md)                   |
| `@nexus-cms/media`            | `.`                            | [packages/media](../packages/media/README.md)                       |
| `@nexus-cms/editor`           | `.`, `./tiptap`, `./markdown`  | [packages/editor](../packages/editor/README.md)                     |
| `@nexus-cms/seo`              | `.`                            | [packages/seo](../packages/seo/README.md)                           |
| `@nexus-cms/blocks`           | `.`                            | [packages/blocks](../packages/blocks/README.md)                     |
| `@nexus-cms/themes`           | `.`                            | [packages/themes](../packages/themes/README.md)                     |
| `@nexus-cms/ui`               | `.`, `./icons`, `./styles.css` | [packages/ui](../packages/ui/README.md)                             |
| `@nexus-cms/sdk`              | `.`, `./client`, `./webhooks`  | [packages/sdk](../packages/sdk/README.md)                           |
| `@nexus-cms/web` (app)        | n/a                            | [apps/web](../apps/web/README.md)                                   |
| `@nexus-cms/worker` (app)     | n/a                            | [apps/worker](../apps/worker/README.md)                             |

## @nexus-cms/core

Ports and dependency-free adapters. No runtime dependencies.

- **Ports (types):** `Database`, `SqlClient`, `Transaction`, `AuthProvider`, `ObjectStorage`, `JobQueue`, `JobHandler`, `MalwareScanner`, `EmailSender`, `AssetDelivery`, `Cache`, `RateLimiter`.
- **Adapters:** `LocalAuthProvider`, `MemoryAuthStore`, `LocalFsStorage`, `MemoryJobQueue`, `MemoryCache`, `MemoryRateLimiter`, `LocalAssetDelivery`, `ConsoleEmailSender`, `MemoryEmailSender`, `ClamAvScanner`, `NoopScanner`.
- **Utilities:** `JobWorker`, `PermanentJobError`, `SecretBox` (AES-256-GCM), `signWebhook`, `verifyWebhookSignature(secret, header, body)`, object key helpers, `Result`.
- **`@nexus-cms/core/testing`:** contract suites `storageContract`, `queueContract`, `scannerContract`, `cacheContract`, `authContract`, `rateLimiterContract`, `localAuthStoreContract` (node:test).

## @nexus-cms/adapter-postgres

`PgDatabase` (`asUser`, `asAnonymous`, `asService`, `close`), `PostgresJobQueue`, `PostgresAuthStore`, `PostgresRateLimiter`, `runMigrations`, `MigrationError`. Script: `pnpm --filter @nexus-cms/adapter-postgres migrate` (same as `pnpm db:migrate`).

## @nexus-cms/adapter-s3

`S3ObjectStorage` for AWS S3, Cloudflare R2, SeaweedFS, MinIO and other S3-compatible stores. Uploads use presigned `PUT` URLs that sign `Content-Type` and `Content-Length`.

## @nexus-cms/adapter-smtp

`SmtpEmailSender({ url, from })` with `send`, `verify`, `close`. Rejects header injection in `from`, recipients and subject.

## @nexus-cms/adapter-oidc

`OidcClient` (`authorizationUrl`, `complete`), `createAuthRequest` (state, nonce, PKCE verifier and challenge), `OidcError`.

## @nexus-cms/runtime

`loadConfig(env)` validates the environment and throws `ConfigError` with every problem; `createContainer(config)` builds all adapters; `getContainer()` caches one container per process. Every setting is in [Configuration](configuration.md).

## @nexus-cms/content

Domain services. Each takes a `Database` and the acting user's id, runs under RLS, and returns `ContentResult<T>` (`{ ok: true, value }` or `{ ok: false, error: { code, message } }`).

- Organizations and sites: `listMyOrganizations`, `createOrganization`, `createSite`, `getSite`, `updateSite`, `deleteSite`, `siteSettingsSchema`.
- Members: `listMembers`, `inviteMember`, `acceptInvitation`, `revokeInvitation`, `changeMemberRole`, `removeMember`, `listSiteMembers`, `setSiteRole`.
- Content types and fields: `listContentTypes`, `getContentType`, `createContentType`, `updateContentType`, `deleteContentType`, `FIELD_TYPES`, `validateFieldValues`.
- Entries: `listEntries`, `searchEntries`, `createEntry`, `getEntry`, `saveEntry`, `publishEntry`, `unpublishEntry`, `requestReview`, `requestChanges`, `schedulePublish`, `scheduleUnpublish`, `cancelSchedule`, `runDueSchedules`, `archiveEntry`, `restoreEntry`, `deleteEntry`, `duplicateEntry`, `listRevisions`, `getRevision`, `restoreRevision`.
- Redirects and blocks: `listRedirects`, `saveRedirect`, `deleteRedirect`, `listReusableBlocks`, `saveReusableBlock`, `deleteReusableBlock`.
- API keys and webhooks: `createApiKey`, `listApiKeys`, `revokeApiKey`, `authenticateApiKey`, `hasScope`, `createWebhook`, `listWebhooks`, `setWebhookActive`, `deleteWebhook`, `listDeliveries`, `emitEvent`, `createWebhookDeliveryHandler`.
- Public reads (anonymous): `getPublicSite`, `resolvePublicPath`, `listPublished`, `getPublishedSummaries`, `listSitemapEntries`, `getPublicBlocks`, `getPublicMedia`, `listPublicRobots`.
- Other: `listActivity`, `getDashboardSummary`, `getProfile`, `updateProfile`, `slugify`.
- Compatibility wrappers for the earlier article API (`listArticles`, `createArticle`, `saveDraft`, `publishArticle`, ...) delegate to the entry functions with type `post`.

## @nexus-cms/media

`createUploadSession`, `completeUpload`, `getUploadStatus`, `processUpload`, `createMediaProcessHandler`, `MEDIA_PROCESS_JOB`, `DEFAULT_POLICY`, `detectType`, `findSvgProblem`, `findPdfProblem`, `generateVariants`, `DEFAULT_VARIANTS`, `FfmpegVideoProcessor`, `DisabledVideoProcessor`, `listMedia`, `getMediaDetail`, `updateMedia`, `deleteMedia`, `cleanupAbandonedUploads`, `cleanupOrphanedFiles`, `PostgresMediaRepository`, `MemoryMediaRepository`. See [Media](media.md).

## @nexus-cms/editor

- `.`: `validateDocument`, `DOCUMENT_VERSION`, `LIMITS`, `renderDocument`, `parseEmbedUrl`, `markdownToDocument`, `documentToMarkdown`, `extractSeoSignals`, `plainText`, `wordCount`. Safe for servers and public pages (no Tiptap).
- `./tiptap`: `createExtensions`, `SLASH_ITEMS`, `filterSlashItems`, `createSlashCommand`.
- `./markdown`: Markdown conversion only.

See [Editor](editor.md).

## @nexus-cms/seo

Pure functions: `analyzeSeo`, `scoreFindings`, `buildPageMetadata`, JSON-LD builders and `serializeJsonLd`, `buildSitemapXml`, `buildSitemapIndexXml`, `splitSitemap`, `buildRobotsTxt`, `sanitizeRobotsExtra`, `normalizePath`, `validateRedirect`, `resolveRedirectChain`. See [SEO](seo.md).

## @nexus-cms/blocks, @nexus-cms/themes, @nexus-cms/ui

- Blocks: `BLOCKS`, `getBlock`, `validateBlockData`, `renderBlock`, `faqItems`, `schemaFromFields`, `isSafeUrl`, `linkHref` (applies the render context's optional `resolveHref` to link URLs). React 19 peer dependency.
- Themes: `THEMES` (`default`, `editorial`, `midnight`, `contrast`), `getTheme`, `validateOverrides`, `resolveTokens`, `themeCss`, `contrastRatio`, `readableForeground`.
- UI: buttons, form controls, dialogs, menus, tabs, tables, toasts, navigation, skeletons, `ThemeProvider` and `ThemeToggle`, icons. Import `@nexus-cms/ui/styles.css` for the tokens.

## @nexus-cms/sdk

`createClient({ baseUrl, apiKey?, fetch?, timeoutMs?, headers? })` with `site(org, site)` (delivery) and `manage` (management), `NexusApiError`, `isRedirect`, `verifyWebhookSignature(secret, header, body)`. `./client` is the browser entry without webhook code. No dependencies. See [API](api.md#sdk).
