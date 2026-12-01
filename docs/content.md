# Content

Content belongs to a website. Every entry has a content type, which decides its fields, whether it has a rich-text body, and its public address. The services are in `packages/content/src` (`entries.ts`, `content-types.ts`, `fields.ts`, `blocks.ts`, `sites.ts`); the schema is in `database/migrations/20261129000006_cms_model.sql`. The reasoning is in [ADR-0009](adr/0009-cms-content-model-and-routing.md).

## Dashboard pages

| Path                                                                   | Page                                                                                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `/dashboard`                                                           | Overview of all your websites, recent content and activity. First-time users create an organization here. |
| `/dashboard/sites/<siteId>`                                            | Website overview                                                                                          |
| `/dashboard/sites/<siteId>/content`                                    | Entries list                                                                                              |
| `/dashboard/entries/<entryId>`                                         | Entry editor                                                                                              |
| `/dashboard/entries/<entryId>/history`                                 | Revisions and published versions                                                                          |
| `/dashboard/sites/<siteId>/types`, `/types/new`, `/types/<key>`        | Content types                                                                                             |
| `/dashboard/sites/<siteId>/blocks`, `/blocks/new`, `/blocks/<blockId>` | Reusable blocks                                                                                           |
| `/dashboard/sites/<siteId>/media`, `/media/<assetId>`                  | Media library ([Media](media.md))                                                                         |
| `/dashboard/sites/<siteId>/seo`                                        | Redirects and sitemap settings ([SEO](seo.md))                                                            |
| `/dashboard/sites/<siteId>/settings`                                   | Site settings                                                                                             |
| `/dashboard/sites/<siteId>/members`                                    | Site roles                                                                                                |
| `/dashboard/sites/<siteId>/developers`                                 | API keys and webhooks ([API](api.md))                                                                     |
| `/dashboard/sites/<siteId>/activity`                                   | Audit log for the website                                                                                 |
| `/dashboard/orgs/<orgId>/members`                                      | Organization members and invitations                                                                      |
| `/dashboard/profile`                                                   | Your profile, password and sessions                                                                       |

The old editor URL `/dashboard/articles/<entryId>` still works and redirects to `/dashboard/entries/<entryId>`.

## Content types

### Built-in types

Every website gets six built-in types when it is created:

| Key            | Name          | URL prefix       | Body | Fields                                                                                        |
| -------------- | ------------- | ---------------- | ---- | --------------------------------------------------------------------------------------------- |
| `post`         | Posts         | none (site root) | yes  | `categories` (→ category, multiple), `tags` (→ tag, multiple), `authors` (→ author, multiple) |
| `page`         | Pages         | none (site root) | yes  | none                                                                                          |
| `landing_page` | Landing pages | none (site root) | yes  | none                                                                                          |
| `category`     | Categories    | `category`       | no   | `description` (textarea, max 500)                                                             |
| `tag`          | Tags          | `tag`            | no   | `description` (textarea, max 500)                                                             |
| `author`       | Authors       | `author`         | yes  | `role` ("Role or job title", text, max 120), `avatar` ("Photo", media), `website` (url)       |

Built-in types cannot be deleted and cannot change their key or URL prefix. You can rename them and change their fields.

### Addresses

The public path of an entry is `/<prefix>/<slug>`, or `/<slug>` for types without a prefix. On the public site this is under `/s/<org>/<site>` (see [SEO](seo.md#public-urls)).

- Posts, pages and landing pages share the site root. A post and a page cannot use the same slug. The database enforces one address per entry with a unique index on `(site_id, locale, route_prefix, slug)`.
- Prefixes are lowercase letters, digits and single hyphens, at most 40 characters, and unique per website.
- Reserved prefixes: `api`, `assets`, `dashboard`, `preview`, `sitemap`, `robots`, `feed`, `search`, `_next`.
- Changing a custom type's prefix moves all its entries. Published entries keep serving their published path until they are published again; publishing then creates a redirect from the old path (see [Slugs and redirects](#slugs-and-redirects)).

### Custom types

Create them at **Website → Content types → New** (needs `site.manage`). No code change is needed.

- **Key:** `^[a-z][a-z0-9_]{1,40}$`, for example `product`. It cannot change later.
- **Name:** 1 to 80 characters. **Description:** up to 300 characters.
- **URL prefix:** required for custom types, for example `products`.
- **Fields:** up to 40.
- A type can be deleted only when it has no entries, including archived ones: "Delete or move the N entries of this type first".

### Field types

| Type        | Value                                                         | Options                                                                      |
| ----------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `text`      | single line, trimmed                                          | `maxLength` (default 300)                                                    |
| `textarea`  | multi-line, trimmed                                           | `maxLength` (default 5000)                                                   |
| `number`    | finite number                                                 | `min`, `max`                                                                 |
| `boolean`   | true or false                                                 |                                                                              |
| `date`      | `YYYY-MM-DD`                                                  |                                                                              |
| `select`    | one of the options                                            | `options` (1 to 50 strings, required)                                        |
| `url`       | `http(s)://`, `mailto:` or a path starting with `/`, max 2048 |                                                                              |
| `media`     | id of a media asset                                           |                                                                              |
| `reference` | ids of entries of another type                                | `to` (target type key, required), `multiple` (otherwise at most one; max 50) |

Every field has `key` (`^[a-z][a-z0-9_]{0,40}$`), `label` (1 to 80 characters), optional `required` and optional `hint` (up to 200 characters). `maxLength` is 1 to 20000.

Reserved field keys: `title`, `slug`, `summary`, `document`, `status`, `relations`, `featuredMediaId`, `seo`, `id`.

Values are validated on every save with a Zod schema built from the definitions. Errors read "<Label> is required" or "<Label>: <problem>". Unknown keys are dropped.

## Entries

Every entry has a title (1 to 200 characters), a slug, an optional summary (up to 1000 characters), the type's fields, an optional featured image, SEO metadata ([SEO](seo.md)), and a document body when the type has one ([Editor](editor.md)).

### Entries list

`/dashboard/sites/<siteId>/content` shows 25 entries per page. Filters:

- **Search** in title and address.
- **Type** and **author** (creator).
- **Status:** All except archived (the default), Draft, Published, Scheduled, Review pending, Archived, Everything.
- **Sort:** Recently updated (the default), Least recently updated, Newest, Oldest, Recently published, Title A–Z, Title Z–A.

Row actions open the editor. Archived entries can be restored or deleted permanently.

### Relations

Reference fields (`categories`, `tags`, `authors` on posts, or your own) are stored in `content_relationships`, one row per target, with `relation` set to the field key and the order kept in `position`. Only entries of the same website and of the field's target type are accepted.

The editor's relation picker searches published and draft entries of the target type by title (archived entries excluded).

When a post is published, its relations are frozen into the published version. Category, tag and author pages on the public site list the published posts that reference them (see [SEO](seo.md#public-urls)).

## Workflow

An entry has a **status** (`draft`, `scheduled`, `published`, `archived`) and a separate **review state** (`none`, `pending`, `changes_requested`). The enum also contains `in_review`, which the app does not use.

| Action             | Who                                                            | Effect                                                                                                                                                              |
| ------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Save (autosave)    | can edit the entry                                             | Updates the working copy. If changes were requested, the review state goes back to none.                                                                            |
| Submit for review  | can edit                                                       | Review state `pending`, with an optional note for the reviewer (up to 2000 characters). Refused for archived entries.                                               |
| Request changes    | can publish the entry                                          | Needs a note ("Explain what should change"). Only from `pending`.                                                                                                   |
| Publish            | can publish the entry                                          | Creates a new published version (see below). Publishing approves a pending review.                                                                                  |
| Unpublish          | can publish the entry                                          | `published` → `draft`. The public page disappears.                                                                                                                  |
| Schedule publish   | can publish                                                    | At least 60 seconds and at most 366 days ahead. A draft becomes `scheduled`. A published entry keeps its live version and publishes the current draft at that time. |
| Schedule unpublish | can publish                                                    | For published or scheduled entries, at least 60 seconds and at most 366 days ahead.                                                                                 |
| Cancel schedule    | can publish                                                    | Removes the queued action. A scheduled entry goes back to `draft`.                                                                                                  |
| Archive            | `content.delete`, or the creator if the entry is not published | Status `archived`. Cancels scheduled actions.                                                                                                                       |
| Restore            | same as archive                                                | `archived` → `draft`.                                                                                                                                               |
| Delete permanently | `content.delete`                                               | Only archived entries: "Archive the entry before deleting it permanently".                                                                                          |
| Duplicate          | can create entries                                             | Creates "<title> (copy)" as a draft with the same body, fields, relations, featured image and SEO (canonical URL cleared).                                          |

Who "can edit" and "can publish" depends on the role: editors and admins can do this for any entry, authors for their own (authors can publish their own entries, contributors cannot publish). See [Database](database.md#roles-and-permissions).

Publishing requires a title and a slug ("An entry needs a title and an address before it can be published"). It is refused when:

- an image or file in the entry is still processing or was rejected: "An image or file in this entry is still processing or was rejected. Remove it or wait until it is ready.",
- another published entry is live at the same address: "Another entry already uses this address",
- the entry is archived.

Each publish runs the SQL function `publish_entry` (see [Database](database.md#write-functions-signed-in-users)), which writes an immutable snapshot to `content_versions`. The public site reads only these snapshots, so editing a published entry changes nothing publicly until you publish again. The editor shows **Unpublished changes** when the working copy differs from the live version.

### Scheduling

Scheduled actions are rows in `publishing_schedules`. The worker checks for due rows every 20 seconds (and once at startup), takes up to 20 at a time with `FOR UPDATE SKIP LOCKED`, and runs each one as the user who scheduled it, with that user's current permissions. A failed scheduled publish is marked `failed` with the error, and a scheduled entry goes back to `draft`. Without a running worker nothing is published on schedule.

## Revisions and versions

- **Revisions** store the title, summary, fields and document of the working copy. Saving creates a revision at most every 5 minutes. Publishing and restoring always create one.
- **Versions** are the published snapshots, numbered from 1.
- The history page (`/dashboard/entries/<entryId>/history`) lists the latest 100 revisions and 100 versions and shows the content of a selected revision.
- **Restore** copies a revision's title, summary, fields and document back into the working copy (after saving the current state as a revision). It does not publish, and it does not change the slug, relations, featured image or SEO.
- Revisions are not pruned.

## Slugs and redirects

- If you do not set a slug, it is generated from the title: accents removed, lowercase, `&` becomes "and", other characters become hyphens, at most 80 characters. If the address is taken, `-2`, `-3` and so on are appended. An empty result becomes `untitled`.
- A slug you type must match `^[a-z0-9]+(?:-[a-z0-9]+)*$` and be at most 80 characters. If it is taken: "Another entry already uses this address. Choose another one."
- **Automatic redirects:** when you publish an entry whose public path differs from its last published path, `publish_entry` creates a `301` redirect from the old path to the new path and updates existing redirects that pointed at the old path, so chains stay one hop long. Changing a slug in a draft does nothing until you publish.
- Manual redirects are managed on the SEO page ([SEO](seo.md#redirects)).

## Reusable blocks

Blocks are typed sections (hero, pricing table, FAQ and so on) from `@nexus-cms/blocks`. There are 12 types: `hero`, `cta`, `feature_grid`, `testimonials`, `pricing`, `faq`, `stats`, `gallery`, `article_list`, `author_profile`, `newsletter`, `logo_cloud`. Their fields are listed in the [blocks README](../packages/blocks/README.md).

A block can be used two ways:

- **Inline:** inserted into one document, with its data stored inside the document (`block` node).
- **Reusable:** saved once at **Website → Blocks** and referenced from documents (`reusableBlock` node with the block id). Editing it changes every page that uses it, after those pages are rendered again. Public pages read reusable blocks through `get_public_blocks`, so the current block data is shown, not a copy from publish time.

Media inside reusable blocks is not recorded in `media_usage`. It is handled separately:

- Publishing an entry also makes public the ready media referenced by the reusable blocks the entry embeds (`publish_entry`).
- Saving a reusable block that a published entry embeds makes the media it now references public (`publish_reusable_block_media`, called by `saveReusableBlock`).
- Media used by a reusable block that a published entry embeds counts as in published use (`media_in_published_use`), so it cannot be deleted.

Reusable block rules: name 1 to 120 characters and unique per website ("A reusable block with this name already exists"); the type cannot change after creation; a block used by entries cannot be deleted ("This block is used by entries. Remove it from them first.").

Block data is validated against the block's schema when saved. Media ids inside inline block data are recorded in `media_usage`, so publishing waits for that media and then makes it public.

## Site settings

`/dashboard/sites/<siteId>/settings` (needs `site.manage`). Stored in `site_settings.settings`:

| Setting                      | Rules                                                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                         | 1 to 120 characters (stored on `sites`)                                                                                                                                             |
| Description                  | up to 500 characters                                                                                                                                                                |
| Logo                         | a media asset of this website                                                                                                                                                       |
| Theme and theme overrides    | see [Customization](customization.md#themes)                                                                                                                                        |
| Navigation                   | up to 12 links (label 1 to 60 characters, href `http(s)://`, `mailto:` or `/path`)                                                                                                  |
| Footer text and footer links | text up to 500 characters, up to 20 links                                                                                                                                           |
| Home page                    | a published entry of this website; otherwise the home page lists the latest posts                                                                                                   |
| Posts per page               | 1 to 50, default 10                                                                                                                                                                 |
| SEO defaults                 | title template, default description, default social image, hide site from search engines, extra robots.txt rules, organization name, `sameAs` profile URLs ([SEO](seo.md#metadata)) |

The sitemap content types are saved on the SEO page and need `seo.manage` as well. If a save includes sitemap types and you lack `seo.manage`, the whole save fails with "You cannot change this site's settings" and nothing is changed.

**Deleting a website** is at the bottom of the settings page. Only organization admins can do it ("Only organization admins can delete websites"), and you must type the website's slug to confirm. It deletes the website and everything it owns from the database, then deletes its stored files. Files that fail to delete are logged (`deleteSite: N of M stored objects could not be deleted`); the worker's orphan cleanup removes leftover processed files later.

## Activity log

Security- and content-relevant actions are written to `audit_logs`: publishing, unpublishing, review requests, scheduling, archiving, restoring, deleting, restoring revisions, media deletion, member and invitation changes, API key and webhook changes, site creation. `/dashboard/sites/<siteId>/activity` shows them for one website, newest first, with filters by area (content, media, site, invitation, member, API key, webhook, organization). Reading the log needs `audit.read`.
