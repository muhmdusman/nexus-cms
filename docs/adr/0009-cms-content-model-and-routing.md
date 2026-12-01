# ADR-0009: Content model, routing and workflow

Status: Accepted (2026-11-29). Implemented in migration `20261129000006_cms_model.sql` and `packages/content`. Refines ADR-0006.

## Context

The first version only supported blog posts at `/<slug>`. A CMS needs pages, taxonomies, authors and user-defined types, each with its own public address, plus a review and scheduling workflow, without giving up the published-snapshot model of ADR-0006.

## Decisions

**Content types are rows, not code.**

- Every site gets six built-in types (`post`, `page`, `landing_page`, `category`, `tag`, `author`), created by `create_site` and protected by a trigger (no delete, no key change).
- Custom types are created in the dashboard. Fields are JSON definitions (`text`, `textarea`, `number`, `boolean`, `date`, `select`, `url`, `media`, `reference`), validated with a Zod schema built from the definition on every save.
- Reference fields are stored in `content_relationships` (relation = field key) instead of inside `fields`, so listings by category, tag or author are a join, and integrity is enforced by foreign keys.

**Routing by URL prefix per type.**

- Each type has a `url_prefix`. Posts, pages and landing pages use the empty prefix (site root); categories, tags and authors use `category`, `tag`, `author`; custom types must choose one.
- The prefix is copied into `content_entries.route_prefix` by a trigger, and a unique index on `(site_id, locale, route_prefix, slug)` guarantees one address per entry. Types that share a prefix share a namespace.
- Prefixes that collide with app routes (`api`, `assets`, `dashboard`, `preview`, `sitemap`, `robots`, `feed`, `search`, `_next`) are refused by a check constraint.
- The published path is frozen into `content_versions.path`. The public site resolves `/<prefix>/<slug>` against live versions only, through `SECURITY DEFINER` functions (`get_published_by_path`, `list_published`, ...). Anonymous users still have no access to drafts.

**Redirects are created by the database on publish.** When a publish moves an entry to a new path, `publish_entry` upserts a 301 from the old path and rewrites redirects that pointed at it. Doing this in the same transaction as the publish means an old URL is never briefly dead, and chains stay one hop long. Changing a draft's slug creates nothing until it is published.

**Next.js status codes.** Server components can only emit 307 and 308. Stored 301/302 are served as 308/307 from the path layout. Emitting real 301/302 would need a database lookup in the request proxy for every request; we accept the mapping because search engines treat 308 like 301 and 307 like 302.

**Workflow as status plus review state.**

- `status` stays `draft`, `scheduled`, `published` or `archived`. Review is a separate `review_status` (`none`, `pending`, `changes_requested`), so a published entry can have a pending review of its next version. The `in_review` enum value from the first migration is not used.
- Permission rules live in triggers (`enforce_publish_permission`, `enforce_review_rules`), so the API, the dashboard and the scheduler cannot diverge.
- Scheduled actions are rows in `publishing_schedules`. The worker runs due rows every 20 seconds as the user who scheduled them, so a user who loses publish rights cannot publish later through an old schedule.

**Revisions are throttled checkpoints.** Autosave writes the working copy on every change, but a revision is stored at most every 5 minutes, plus on publish and restore. This keeps history useful without one row per keystroke.

## Consequences

- One public address per entry and locale; posts and pages cannot share a slug.
- Only the `en` locale is routed today (`get_published_by_path` defaults to `'en'` and the app does not pass a locale). Multi-locale routing needs a later change.
- `rendered_html` in `content_versions` is not filled; public pages render the stored document per request.
- Adding a built-in type requires a migration that replaces `create_site` and the default functions, and backfills existing sites.
