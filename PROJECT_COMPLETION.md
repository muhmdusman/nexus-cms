# NEXUS CMS: Project Completion Tracker

Branch: `feature/complete-cms` (from `main` at `f69971c`). Statuses: `[ ]` not started, `[-]` in progress, `[x]` done and verified, `[!]` blocked.
"Verified" names the check that was actually run. Remote CI runs once at the end (section 9).

## 0. Audit of the starting point (2026-11-29)

Working end to end before this phase (verified by CI on `main`): accounts (password, sessions, verification, reset, SMTP), organizations, sites, members and invitations, articles with a Tiptap editor (basic marks, headings, lists, quote, code, rule, image), autosave, preview, publish/unpublish with immutable snapshots, media upload pipeline (sniffing, limits, SVG guard, ClamAV gate, Sharp WebP/AVIF variants), public article pages with metadata, JSON-LD and sitemap, migration runner, Docker images.

Missing or partial (from inspecting the code, not the old plan):
- Only the `post` type is usable. No pages, categories, tags, authors, custom types, relationships, routing per type.
- No review, scheduling, archive, duplicate, revision history UI or restore.
- Editor lacks tables, callouts, embeds, video, reusable/marketing blocks, slash menu, drag handles, Markdown import/export, syntax highlighting, draft recovery.
- Media library has no details, alt-text editing, search, deletion, usage view, video or PDF support.
- SEO: no analyzer, redirects, site-level SEO settings, robots management, sitemap for non-posts, WebPage/Organization/Person/FAQ JSON-LD.
- No `@nexus-cms/ui` package, no blocks or themes, no skeletons, no dark mode, no public navigation/footer.
- Dashboard has no overview, content search/filters/pagination, activity log, settings, profile, API keys, webhooks.
- No public or management HTTP API, no SDK, no examples.
- Security: no CSP with nonces, rate limits are per process.
- No lint/format setup. Docs cover only part of what exists.

## 1. Toolchain (prerequisite for local validation)

- [ ] T0.1 Decide all new dependencies and add them to package manifests.
- [ ] T0.2 `toolchain.yml` workflow (push to `toolchain/*` only): install, bundle node_modules + portable PostgreSQL + SeaweedFS + Mailpit + ffmpeg; upload lockfile.
- [ ] T0.3 Restrict `ci.yml` to pull requests, `main` and `ci/**` pushes so routine pushes do not run CI.
- [ ] T0.4 Local scripts to start Postgres and SeaweedFS from the bundle; run existing tests locally.

## 2. Milestones and tasks

### M1. Content model and CMS core (owner: coordinator)
- [ ] T1.1 Migration 0006: `url_prefix` per content type, reserved-slug and shared-namespace uniqueness, `summary` column, review fields (`submitted_at`), indexes for list queries, `rate_limits`, `api_keys.user_id`, `webhook_deliveries`, site settings defaults. Accept: migrations apply on empty DB; SQL tests extended.
- [ ] T1.2 Generic entry service: list (search, type, status, author, sort, pagination), create for any type, save (title, slug, summary, fields, document, relationships, SEO), duplicate, archive, restore, delete. Accept: Postgres tests incl. authorization failures.
- [ ] T1.3 Custom content types: create/edit types with typed fields (text, textarea, number, boolean, date, select, url, media, reference, rich text); field validation with Zod built from the definition. Accept: entry save rejects invalid field values; tests.
- [ ] T1.4 Workflow: submit for review, approve/publish, request changes, schedule publish/unpublish (worker job), archive/restore. Accept: tests for each transition and who may perform it.
- [ ] T1.5 Revisions: list, view, restore a revision as the working copy; published version history. Accept: tests.
- [ ] T1.6 Relationships: categories, tags, author, related entries; public category/tag/author pages. Accept: tests + e2e.
- [ ] T1.7 Slug changes on published entries create redirects automatically. Accept: tests.
- [ ] T1.8 Site settings: name, description, logo, default locale, navigation menu, footer, theme, SEO defaults; site deletion (org admins). Accept: tests.

### M2. Authentication, authorization, API (owner: coordinator)
- [ ] T2.1 Profile page: display name, change password (ends other sessions), sign out all sessions.
- [ ] T2.2 Database-backed rate limiting shared across instances (replaces in-memory). Accept: tests.
- [ ] T2.3 API keys: create (shown once, hashed), scopes (`content:read`, `content:write`, `content:publish`, `media:read`), revoke, last used; key acts with its creator's permissions intersected with scopes. Accept: tests.
- [ ] T2.4 HTTP API v1: public delivery (published entries, lists, site info, media URLs) and management (entries CRUD, publish) with API key auth; JSON errors; OpenAPI document. Accept: integration tests over HTTP in e2e job.
- [ ] T2.5 Webhooks: CRUD, HMAC-SHA256 signed deliveries via the job queue with retries, delivery log, secrets encrypted with `NEXUS_SECRETS_KEY`. Accept: tests with a local receiver.
- [ ] T2.6 CSP with per-request nonces and security headers in Next `proxy`. Accept: e2e asserts header and no CSP violations.
- [ ] T2.7 Site-level role assignment UI (site_members). Accept: tests.
- [ ] T2.8 Generic OIDC sign-in (Google-compatible), optional, off unless configured. Accept: test against a local OIDC stub.
- [ ] T2.9 Audit log written for security-relevant actions; activity page. Accept: tests.

### M3. Editor (owner: editor agent, coordinator integrates)
- [ ] T3.1 Document schema v1 additions: tables, callout, embed (YouTube/Vimeo allow-list), video (media asset), block (typed marketing/reusable blocks), reusable block reference. Validator + renderer + Tiptap schema stay in agreement (existing test).
- [ ] T3.2 Tiptap UI: table editing, callout, embed dialog, slash command menu, drag handle + keyboard move up/down, placeholder, character/word count, syntax highlighting (lowlight) in editor and public render.
- [ ] T3.3 Markdown import/export (server-side, no DOM). Accept: round-trip tests.
- [ ] T3.4 Draft recovery: local backup when saving fails; restore prompt. Accept: e2e.
- [ ] T3.5 Block editing UI: insert a block, edit its fields in a dialog generated from the block definition, live preview.

### M4. Media (owner: media agent)
- [ ] T4.1 Media library page: grid/list, search, filter by kind/status, pagination, details panel (metadata, variants, usage), alt text and title editing.
- [ ] T4.2 Deletion: refuse when used by published content, otherwise delete DB rows and all stored objects; cleanup job for orphans. Accept: tests.
- [ ] T4.3 Video: MP4/WebM sniffing, `VideoProcessor` port, ffmpeg adapter (probe, H.264 MP4 transcode with size cap, poster image), disabled adapter with a clear rejection when ffmpeg is absent. Accept: tests with ffmpeg.
- [ ] T4.4 PDF documents: sniffing, scan, private storage, signed download links; public link when attached to published content. Accept: tests.

### M5. SEO (owner: SEO agent)
- [ ] T5.1 Analyzer: title/description length, heading hierarchy, image alt text, internal/external links, word count, focus keyword placement, readability, duplicate titles/descriptions in site, slug quality; actionable findings. Editor sidebar shows them. Accept: unit tests.
- [ ] T5.2 Redirects manager UI + resolution on the public site (301/302/307/308), loop prevention, hit counts. Accept: tests + e2e.
- [ ] T5.3 Sitemap index per site covering pages, posts, categories, tags, authors; per-site robots.txt with custom rules; site-wide noindex. Accept: tests.
- [ ] T5.4 JSON-LD: WebSite + Organization on home, WebPage for pages, Person for authors, FAQPage for FAQ blocks, BreadcrumbList everywhere. Accept: tests validate output.

### M6. UI ecosystem (owner: UI agent)
- [ ] T6.1 `@nexus-cms/ui`: tokens, theme provider (light/dark), Button, Input, Textarea, Select, Checkbox, Label, Field, Card, Badge, Alert, Dialog, DropdownMenu, Tabs, Tooltip, Toast, Table, Pagination, Breadcrumbs, EmptyState, Spinner, skeleton set. Accept: Vitest + Testing Library + axe tests.
- [ ] T6.2 `@nexus-cms/blocks`: hero, CTA, feature grid, testimonials, pricing, FAQ, stats, gallery, article list, author profile, newsletter (external form action), logo cloud; each with Zod schema, renderer, editor field config. Accept: tests.
- [ ] T6.3 Themes: built-in themes as CSS variables, per-site selection and overrides; public site header/navigation/footer. Accept: e2e.
- [ ] T6.4 Dashboard migrated to `@nexus-cms/ui`; loading skeletons, empty and error states, dark mode.

### M7. Dashboard (owner: coordinator)
- [ ] T7.1 Overview: counts, recent activity, drafts awaiting review, scheduled items, processing media.
- [ ] T7.2 Content section per site: all types, search, filters, sort, pagination, bulk-safe actions.
- [ ] T7.3 Content types, settings (general, navigation, theme, SEO), redirects, API keys, webhooks, activity pages.
- [ ] T7.4 Navigation shell: sidebar per site, breadcrumbs, responsive.

### M8. Developer experience
- [ ] T8.1 `@nexus-cms/sdk`: typed client for the public and management API. Accept: tests against the running app (e2e job).
- [ ] T8.2 `examples/`: Node script using the SDK (list, create draft, publish) and a static-site export example. Accept: run in e2e job.
- [ ] T8.3 ESLint (flat config) + Prettier; whole repo passes.
- [ ] T8.4 Package READMEs and `exports` for every package.

### M9. Documentation
- [ ] T9.1 docs/: installation, local development, configuration reference, architecture, database, authentication, editor, media, SEO, API reference, packages, customization (themes, blocks, adapters), deployment (Docker), troubleshooting. Every statement checked against code.

### M10. Final validation (once)
- [ ] T10.1 Local: typecheck, lint, format, unit + integration tests, migrations on empty DB, production build.
- [ ] T10.2 E2E specs extended to the Definition of Done flow (sections, pages, categories, media library, SEO, redirects, API, SDK, roles).
- [ ] T10.3 Security review (authorization paths, RLS tests, headers, secrets).
- [ ] T10.4 One remote CI run; fix and rerun only what failed.
- [ ] T10.5 Open the pull request after CI passes.

## 3. Decisions log
- (filled in as work proceeds)
