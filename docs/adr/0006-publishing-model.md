# ADR-0006: Draft vs published

Status: Accepted

- `content_entries` holds the mutable working copy (draft). Anonymous clients have no policy on it.
- `content_revisions`: append-only autosave and edit history for the working copy.
- `content_versions`: immutable snapshot written by `publish_entry()` (document, sanitized HTML, frozen SEO). `content_entries.published_version_id` points to the live one.
- Anonymous clients may select a `content_versions` row only if it is the live pointer of a published entry (`private.is_live_version`).
- Unpublish sets status back and leaves the pointer so history is intact; the policy requires `status = 'published'`.
- Publish is blocked while referenced media is not `READY`.
- Preview: authenticated route reading `content_entries` under the user's RLS, `Cache-Control: private, no-store`, `noindex`.
- Public pages never cache tenant-private content. Published pages use ISR with on-demand revalidation triggered by publish/unpublish.

Open point: the public renderer needs lookup by (site, type, locale, slug). Add an RPC `get_published_entry(...)` in the slice rather than widening anon access.
