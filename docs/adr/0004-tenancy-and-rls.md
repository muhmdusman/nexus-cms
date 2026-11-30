# ADR-0004: Tenancy model and RLS

Status: Accepted. Implementation unexecuted. Updated by ADR-0008: caller identity comes from `private.current_user_id()`; no Supabase schema dependency.

## Decision

- Hierarchy: `organizations` 1-N `sites`. Users join organizations (`organization_members`) and may receive extra grants on single sites (`site_members`).
- Roles and permissions are rows (`roles`, `permissions`, `role_permissions`), so the policy is data, not scattered SQL. `private.has_permission(org, site, perm)` is the single check used by RLS and server code.
- Tenant integrity: every site-owned table has a composite FK `(site_id, organization_id) -> sites(id, organization_id)`. A row can't claim a site from another organization. Child references use `(id, site_id)` composite keys for the same reason.
- `SUPER_ADMIN` is platform-level (`platform_admins`), not a profile column.
- Privilege escalation guard: trigger `enforce_role_rank` rejects granting a role above the caller's own.
- Server-owned columns (media status, published pointers) are protected by column grants and triggers, not just policies.
- Helper functions are `SECURITY DEFINER` with `search_path = ''` and live in a non-exposed `private` schema.
- Service role is used only by trusted server code (worker, jobs). Never in browsers.

## Known limits

- `nexus.trusted_rpc` / `nexus.publishing` are session GUC flags set inside definer functions. They are safe only while clients cannot run arbitrary SQL, which holds for PostgREST but must be re-evaluated if direct SQL access is ever offered.
- Per-row policy cost: `has_permission` does indexed lookups. Measure with `EXPLAIN` on lists once data exists.
