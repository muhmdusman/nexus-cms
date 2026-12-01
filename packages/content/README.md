# @nexus-cms/content

Domain services for NEXUS: organizations, sites and settings, members and invitations, content types and fields, entries and their workflow, revisions, redirects, reusable blocks, API keys, webhooks, the activity log, profiles, and the anonymous reads used by the public site and the delivery API.

Each function takes a `Database` (from `@nexus-cms/core`) and, for user actions, the acting user's id. It runs the work with `db.asUser(userId, ...)`, so PostgreSQL Row Level Security decides what is allowed, and returns a `ContentResult<T>`:

```ts
import { createEntry, publishEntry } from "@nexus-cms/content";

const created = await createEntry(db, userId, {
  siteId,
  typeKey: "post",
  title: "Hello world",
});
if (!created.ok) throw new Error(created.error.message); // error.code: invalid_input, forbidden, not_found, conflict, slug_taken, ...
const published = await publishEntry(db, userId, created.value.id);
```

Main groups (see [Packages](../../docs/packages.md#nexus-cmscontent) for the full list):

| Area                 | Functions                                                                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organizations, sites | `createOrganization`, `createSite`, `getSite`, `updateSite`, `deleteSite`                                                                                                                                                                                                 |
| Members              | `inviteMember`, `acceptInvitation`, `changeMemberRole`, `removeMember`, `setSiteRole`                                                                                                                                                                                     |
| Types                | `createContentType`, `updateContentType`, `deleteContentType`, `validateFieldValues`                                                                                                                                                                                      |
| Entries              | `listEntries`, `createEntry`, `getEntry`, `saveEntry`, `publishEntry`, `unpublishEntry`, `requestReview`, `requestChanges`, `schedulePublish`, `scheduleUnpublish`, `runDueSchedules`, `archiveEntry`, `restoreEntry`, `deleteEntry`, `duplicateEntry`, `restoreRevision` |
| SEO, blocks          | `saveRedirect`, `listRedirects`, `saveReusableBlock`, `deleteReusableBlock`                                                                                                                                                                                               |
| API                  | `createApiKey`, `authenticateApiKey`, `createWebhook`, `emitEvent`, `createWebhookDeliveryHandler`, `isPrivateAddress`                                                                                                                                                    |
| Public               | `resolvePublicPath`, `listPublished`, `listSitemapEntries`, `getPublicBlocks`, `listPublicRobots`                                                                                                                                                                         |

Behavior is documented in [Content](../../docs/content.md), [Authentication](../../docs/authentication.md) and [API](../../docs/api.md). `saveEntry` and `publishEntry` take `EntryOptions` with an optional `validateBlock` hook; the web app passes the `@nexus-cms/blocks` registry.

Dependencies: `@nexus-cms/core`, `@nexus-cms/editor` (document validation), `@nexus-cms/seo` (redirect validation and path normalization, robots sanitizing), `@nexus-cms/themes` (theme override validation), `zod`.

## Tests

```sh
DATABASE_URL=postgresql://nexus:nexus_dev_password@127.0.0.1:54322/nexus NEXUS_REQUIRE_DB=1 pnpm --filter @nexus-cms/content test
```

All suites run against a migrated database, including authorization failures and tenant isolation. Without `DATABASE_URL` they are skipped.
