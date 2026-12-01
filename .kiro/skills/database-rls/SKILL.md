---
name: database-rls
description: Add or change PostgreSQL tables, migrations, RLS policies, and permission logic in NEXUS CMS.
---

# Database and RLS

1. Read `docs/adr/0004-tenancy-and-rls.md`, `docs/adr/0008-provider-independence.md`, and existing migrations in `database/migrations/`.
2. The schema must run on plain PostgreSQL 15+. Do not reference `auth.*`, `vault.*`, `storage.*` or Supabase-only extensions. Supabase-only SQL goes in `deployments/supabase/`.
3. Caller identity is `private.current_user_id()`. Use `(select private.current_user_id())` in policies.
4. New table checklist: `organization_id` (+ `site_id` with composite FK to `sites(id, organization_id)`), RLS enabled, policies per operation, indexes for each FK and common filter, `updated_at` handled by the existing trigger loop, a test proving org B cannot read or write org A rows.
5. Permissions come from `role_permissions`. Add rows in a migration instead of hardcoding role names in policies.
6. Helpers are `SECURITY DEFINER`, `set search_path = ''`, in `private`. Privileged multi-step operations are RPCs. Revoke execute from `anon`/`public`.
7. Server-owned columns are protected by column grants or triggers, not UI logic.
8. Never edit an applied migration. Add a new timestamped file.
9. Validate: `pnpm db:reset`, then the SQL tests in `database/tests/`.
