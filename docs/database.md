# Database

NEXUS uses one PostgreSQL 15+ database. The schema is in `database/migrations` (six files at the time of writing) and the SQL security tests are in `database/tests/rls.sql`. Design decisions are in [ADR-0004](adr/0004-tenancy-and-rls.md), [ADR-0006](adr/0006-publishing-model.md) and [ADR-0009](adr/0009-cms-content-model-and-routing.md).

## Tenancy

- An **organization** owns **sites**. A site owns content, media, SEO data, API keys and webhooks.
- Every organization-owned row has `organization_id`. Every site-owned row has `site_id` and `organization_id`, tied together by a composite foreign key to `sites(id, organization_id)`. A row can therefore never point at a site of another organization.
- Child rows that reference other site-owned rows use composite keys too, for example `media_usage (asset_id, site_id) → media_assets (id, site_id)`. This blocks attaching another tenant's media to your entry.

## Tables

### Identity and access

| Table                                      | Contents                                                                                                                                                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                                    | Identity subject: `email` (citext, unique), `email_verified_at`, `password_hash` (scrypt, null for SSO-only accounts), `external_provider`, `external_subject`. Not readable by `anon` or `authenticated`. |
| `profiles`                                 | One per user (created by a trigger): `display_name`, `avatar_url`, `locale`.                                                                                                                               |
| `platform_admins`                          | Platform super admins. No policies: service role only.                                                                                                                                                     |
| `roles`, `permissions`, `role_permissions` | Reference data seeded by migrations (see [Roles and permissions](#roles-and-permissions)).                                                                                                                 |
| `organizations`                            | `name`, `slug` (unique).                                                                                                                                                                                   |
| `organization_members`                     | `(organization_id, user_id, role_key)`.                                                                                                                                                                    |
| `site_members`                             | Extra site-level role for an organization member.                                                                                                                                                          |
| `invitations`                              | Hashed token, invited email and role, status `pending`/`accepted`/`revoked`/`expired`, `expires_at` (7 days).                                                                                              |
| `auth_sessions`                            | Hashed session tokens, `expires_at`, `user_agent`, `last_seen_at`. Service role only.                                                                                                                      |
| `auth_tokens`                              | Hashed single-use tokens, `purpose` `verify_email` or `reset_password`. Service role only.                                                                                                                 |
| `api_keys`                                 | Site-scoped keys: `key_prefix`, `key_hash` (SHA-256), `scopes`, `expires_at`, `revoked_at`, `last_used_at`, `created_by`.                                                                                  |

### Sites

| Table                         | Contents                                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sites`                       | `name`, `slug` (unique per organization), `default_locale`.                                                                                                  |
| `site_settings`               | One JSON document per site (description, logo, theme, navigation, footer, home page, posts per page, SEO defaults). See [Content](content.md#site-settings). |
| `sitemap_settings`            | `include_types` (content type keys in the sitemap), plus `default_changefreq`, `default_priority`, `robots_txt_extra` (not used by the app).                 |
| `site_domains`, `site_themes` | In the schema but not used by the app. Custom domains are not served; themes are chosen in `site_settings`.                                                  |

### Content

| Table                   | Contents                                                                                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content_types`         | `key`, `name`, `fields` (JSON field definitions), `url_prefix`, `has_body`, `is_builtin`, `sort_order`.                                                                                                                 |
| `content_entries`       | The draft working copy: `title`, `slug`, `summary`, `fields`, `document`, `featured_media_id`, `status`, review fields, `scheduled_for`, `route_prefix` (copied from the type), `published_version_id`, `published_at`. |
| `content_revisions`     | Editing history (title, summary, fields, document). Append-only for users.                                                                                                                                              |
| `content_versions`      | Immutable published snapshots: `title`, `slug`, `path`, `type_key`, `fields` (including `featuredMediaId`, `summary`, `relations`), `document`, `seo`. The public site reads only these.                                |
| `content_relationships` | Reference field values: `(from_entry_id, to_entry_id, relation, position)`, where `relation` is the field key.                                                                                                          |
| `content_blocks`        | Reusable blocks: `block_type`, `name` (unique per site, case-insensitive), `data`.                                                                                                                                      |
| `publishing_schedules`  | Pending scheduled `publish`/`unpublish` actions, at most one queued per entry and action.                                                                                                                               |

### Media

| Table                   | Contents                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `media_uploads`         | Upload sessions: quarantine key, declared name, type and size, status, `expires_at`.                                                             |
| `media_assets`          | Processed files: `kind`, `status`, size, dimensions, duration, checksum, `alt_text`, `title`, `metadata`, `rejection_reason`, `is_public`.       |
| `media_variants`        | One row per stored output (`original`, `thumbnail`, `small`, `medium`, `large`, `poster`, `video`, `file`, and the unused `preview`) and format. |
| `media_usage`           | Which entry uses which asset, and where (`field_path`).                                                                                          |
| `media_processing_jobs` | In the schema but not used; processing jobs go through `background_jobs`.                                                                        |

### SEO

| Table                           | Contents                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seo_metadata`                  | One per entry: SEO title, meta description, canonical URL, robots index/follow, OG image, focus keyword. Frozen into `content_versions.seo` at publish. |
| `redirects`                     | `source_path`, `destination`, `type` (`301`, `302`, `307`, `308`), `hit_count`, `is_active`.                                                            |
| `structured_data`, `seo_audits` | In the schema but not used. JSON-LD is generated at render time; analyzer results are not stored.                                                       |

### Operations

| Table                | Contents                                                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `background_jobs`    | The job queue: `kind`, `payload`, `status`, `run_at`, `attempts`, `max_attempts`, `lease_until`, `idempotency_key`. Service role only. |
| `webhooks`           | URL, name, `events`, encrypted secret, `is_active`.                                                                                    |
| `webhook_deliveries` | Delivery log: event, payload, status, attempts, response status, error.                                                                |
| `rate_limits`        | Fixed-window counters for the Postgres rate limiter. Service role only.                                                                |
| `audit_logs`         | Append-only activity log: actor, action, resource, metadata.                                                                           |
| `schema_migrations`  | Created by the migration runner.                                                                                                       |

## Row Level Security

RLS is enabled on every table in the `public` schema. CI fails if any public table has RLS off.

### How the app connects

The app connects with the role in `DATABASE_URL` and switches role inside every transaction (`packages/adapter-postgres/src/pg-database.ts`):

| Method                  | SQL                                                                                                                  | Used for                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `db.asUser(userId, fn)` | `set_config('request.jwt.claims', '{"sub":"<id>","role":"authenticated"}', true)` and `set local role authenticated` | Everything a signed-in user does, including API key requests (as the key's creator) |
| `db.asAnonymous(fn)`    | `set local role anon`                                                                                                | Public site and public API reads                                                    |
| `db.asService(fn)`      | `set local role service_role`                                                                                        | Auth store, rate limiter, API key lookup, worker jobs, webhook emission             |

`private.current_user_id()` reads `sub` from `request.jwt.claims`. This is the same convention PostgREST uses, so the schema also works on Supabase.

### Helper functions

All are `SECURITY DEFINER` with an empty `search_path`, in the `private` schema:

- `has_permission(org, site, perm)`: true for platform admins, when the caller's organization role grants `perm`, or when the caller's role on that site grants it.
- `is_org_member(org)`, `is_platform_admin()`.
- `can_edit_entry(entry)`: `content.update`, or `content.update_own` on an entry the caller created.
- `can_publish_entry(entry)`: `content.publish`, or `content.publish_own` on an entry the caller created.
- `is_live_version(version)`: the version is the published version of a published entry.

### Policy summary

- **Reference data** (`roles`, `permissions`, `role_permissions`): readable by signed-in users.
- **Organizations and members:** members read; `org.manage` edits or deletes the organization; `org.members.manage` changes members and invitations. A member may always remove themselves.
- **Sites:** read with `content.read`; insert with `site.create`; update with `site.manage`; delete with `org.manage`.
- **Site-owned tables** follow a (read, write) permission pair: `site_settings`, `content_types` (`content.read`, `site.manage`); `content_blocks` (`content.read`, `content.update`); `redirects`, `sitemap_settings` (`content.read`, `seo.manage`); `webhooks` (`webhooks.manage` for both).
- **Entries:** read with `content.read`; insert with `content.create`; update with `content.update`, or `content.update_own` on your own entries; delete with `content.delete`.
- **Entry-scoped tables:** `seo_metadata` writes need `can_edit_entry` and `seo.edit` or `seo.manage`. `media_usage`, `content_relationships` and `content_revisions` writes need `can_edit_entry`. `publishing_schedules` writes need `can_publish_entry`.
- **Media:** read with `media.read`; uploads insert with `media.upload` (status must be `PENDING_UPLOAD`); assets update and delete with `media.manage`. Users can update only the `alt_text`, `filename`, `is_public` and `title` columns. Variants and processing results are written by the service role (the worker), so a client can never mark an asset `READY`.
- **Anonymous:** no table access to drafts. `anon` can select `content_versions` rows that are live, and `media_assets`/`media_variants` rows of public, `READY` assets, never the `original` variant. Everything else goes through the public functions below.
- **Server-only tables** (`auth_sessions`, `auth_tokens`, `background_jobs`, `rate_limits`, `platform_admins`) have RLS on and no policies.
- **Audit logs:** read with `audit.read`; written only by `SECURITY DEFINER` functions.

### Triggers that enforce rules

| Trigger function                                | Rule                                                                                                                                                                             |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enforce_publish_permission`                    | Changing status to `published` or `scheduled`, or away from `published`, needs publish rights. `published_version_id` and `published_at` can only be changed by `publish_entry`. |
| `enforce_review_rules`                          | Only users who can publish may set `changes_requested`. Archiving needs `content.delete`, or being the creator of an entry that is not published.                                |
| `enforce_role_rank`                             | Nobody may grant a role ranked above their own highest organization role, and nobody may grant `SUPER_ADMIN`. Applies to members, site members and invitations.                  |
| `guard_member_change`                           | Nobody may change or remove a member who outranks them (leaving yourself is allowed). An organization must keep at least one `ORGANIZATION_ADMIN`.                               |
| `protect_builtin_types`                         | Built-in content types cannot be deleted or change their key.                                                                                                                    |
| `set_entry_route_prefix`, `cascade_type_prefix` | Copy the type's `url_prefix` into `content_entries.route_prefix`.                                                                                                                |

Service-role connections (`current_user_id()` is null) skip the permission triggers. The scheduler does not rely on this: it runs each schedule as the user who created it.

## Roles and permissions

Roles, from `20261129000001_foundation_schema.sql` (higher rank means more privileged):

| Role                 | Rank | Description                                                                          |
| -------------------- | ---- | ------------------------------------------------------------------------------------ |
| `SUPER_ADMIN`        | 100  | Platform administrator (via `platform_admins`; cannot be granted in an organization) |
| `ORGANIZATION_ADMIN` | 90   | Full control of an organization                                                      |
| `SITE_ADMIN`         | 70   | Full control of assigned sites                                                       |
| `EDITOR`             | 50   | Edits and publishes all content                                                      |
| `AUTHOR`             | 30   | Creates, edits and publishes own content                                             |
| `CONTRIBUTOR`        | 20   | Creates and edits own drafts; cannot publish                                         |
| `VIEWER`             | 10   | Read-only access                                                                     |

Permission matrix (`role_permissions` seed in migrations 0001 and 0003). `SUPER_ADMIN` has the same permissions as `ORGANIZATION_ADMIN`.

| Permission                                              | ORG_ADMIN | SITE_ADMIN | EDITOR | AUTHOR | CONTRIBUTOR | VIEWER |
| ------------------------------------------------------- | --------- | ---------- | ------ | ------ | ----------- | ------ |
| `org.manage` (organization settings, delete sites)      | ✓         |            |        |        |             |        |
| `org.members.manage` (members, invitations, site roles) | ✓         |            |        |        |             |        |
| `site.create`                                           | ✓         |            |        |        |             |        |
| `site.manage` (settings, content types)                 | ✓         | ✓          |        |        |             |        |
| `content.read`                                          | ✓         | ✓          | ✓      | ✓      | ✓           | ✓      |
| `content.create`                                        | ✓         | ✓          | ✓      | ✓      | ✓           |        |
| `content.update` (any entry)                            | ✓         | ✓          | ✓      |        |             |        |
| `content.update_own`                                    | ✓         | ✓          | ✓      | ✓      | ✓           |        |
| `content.publish` (any entry)                           | ✓         | ✓          | ✓      |        |             |        |
| `content.publish_own`                                   | ✓         | ✓          | ✓      | ✓      |             |        |
| `content.delete` (archive, delete)                      | ✓         | ✓          | ✓      |        |             |        |
| `media.read`                                            | ✓         | ✓          | ✓      | ✓      | ✓           | ✓      |
| `media.upload`                                          | ✓         | ✓          | ✓      | ✓      | ✓           |        |
| `media.manage` (edit, delete)                           | ✓         | ✓          | ✓      |        |             |        |
| `seo.edit` (SEO of entries you can edit)                | ✓         | ✓          | ✓      | ✓      | ✓           |        |
| `seo.manage` (redirects, sitemap settings)              | ✓         | ✓          | ✓      |        |             |        |
| `webhooks.manage`                                       | ✓         | ✓          |        |        |             |        |
| `apikeys.manage`                                        | ✓         |            |        |        |             |        |
| `audit.read`                                            | ✓         | ✓          |        |        |             |        |

A site role (from `site_members`) adds that role's permissions on one site. It never removes permissions the organization role already grants.

## SQL functions

### Write functions (signed-in users)

| Function                                                                | What it does                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create_organization(name, slug)`                                       | Creates the organization, makes the caller `ORGANIZATION_ADMIN`, writes an audit entry.                                                                                                                                                                                    |
| `create_site(organization, name, slug)`                                 | Needs `site.create`. Creates the site, its settings and sitemap settings, the six built-in content types, and an audit entry.                                                                                                                                              |
| `publish_entry(entry, rendered_html default null)`                      | See below.                                                                                                                                                                                                                                                                 |
| `accept_invitation(token)`                                              | Checks the token hash, the expiry and that the invitation was sent to the caller's email. Marks the email verified, adds the membership (and the site role for site-scoped invitations), marks the invitation accepted, writes an audit entry. Error `22023` when invalid. |
| `record_audit(org, site, action, resource_type, resource_id, metadata)` | Lets members append audit entries; the actor is always the caller.                                                                                                                                                                                                         |
| `media_in_published_use(asset)`                                         | True if a live version or the site settings reference the asset. Used to refuse deletion.                                                                                                                                                                                  |

`publish_entry` runs as one transaction:

1. Locks the entry and checks `can_publish_entry` (error `42501`).
2. Refuses archived entries (`55000`), an empty slug (`23514`), and entries that reference media (in `media_usage` or as the featured image) that is not `READY` (`55000`).
3. Refuses if another published entry of the site is live at the same path and locale (`23505`).
4. Inserts a `content_versions` row with the title, slug, path, type key, fields plus `featuredMediaId`, `summary` and `relations`, the document and a copy of `seo_metadata`.
5. Sets the entry to `published`, points `published_version_id` at the new version, sets `published_at` the first time, and clears `scheduled_for` and the review state.
6. If the public path changed since the last published version, upserts a `301` redirect from the old path to the new one and rewrites existing redirects that pointed at the old path. It deletes any redirect whose source is the new path.
7. Marks referenced `READY` media public (`is_public = true`): assets in `media_usage`, the featured image and the OG image.
8. Deletes the queued publish schedule and writes an audit entry `content.publish`.

The application always calls it as `publish_entry($1)`, so `content_versions.rendered_html` stays null. Public pages render the stored document at request time.

### Public read functions (`anon`)

All are `SECURITY DEFINER` and return only published data. Organization and site slugs are matched case-insensitively.

| Function                                                              | Returns                                                                                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get_public_site_info(org, site)`                                     | Site and organization ids and names, default locale, settings JSON                                                                                     |
| `get_published_by_path(org, site, prefix, slug, locale default 'en')` | One live entry at `/<prefix>/<slug>` (or `/<slug>`)                                                                                                    |
| `list_published(org, site, type, relation, target, limit, offset)`    | Live entries, newest first, optionally filtered by type and by a relation containing `target`. `limit` is clamped to 1-100. Includes a `total` column. |
| `get_published_summaries(org, site, ids[])`                           | Title, path and fields of live entries by id                                                                                                           |
| `find_public_redirect(org, site, path)`                               | Destination and type of an active redirect, and increments `hit_count`                                                                                 |
| `list_sitemap_entries(org, site)`                                     | Paths of live entries whose type is in `sitemap_settings.include_types` and that are not noindex (at most 50,000)                                      |
| `get_public_blocks(org, site, ids[])`                                 | Reusable block data                                                                                                                                    |
| `list_public_robots()`                                                | Each site's `noindexSite` and `robotsExtra` settings (at most 5,000 sites)                                                                             |

Older functions from migration 0003 (`get_public_site`, `get_published_entry`, `list_published_entries`) and `resolve_site(hostname)` from 0001 still exist but the app no longer calls them.

### Service-role functions

`rate_limit_hit(key, limit, window_seconds)` increments a fixed-window counter and returns whether the call is allowed.

## Migration runner

`pnpm db:migrate` runs `packages/adapter-postgres/src/migrate-cli.ts` against `database/migrations`. It uses `MIGRATE_DATABASE_URL`, or `DATABASE_URL`. Details and the rule against editing applied migrations are in [Local development](local-development.md#migrations).

The migrations use only standard PostgreSQL and the `pgcrypto`, `citext` and `pg_trgm` extensions. They create the roles `anon`, `authenticated` and `service_role` if missing (Supabase already has them).
