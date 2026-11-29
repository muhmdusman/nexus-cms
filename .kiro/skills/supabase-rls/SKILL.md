---
name: supabase-rls
description: Add or change Supabase tables, migrations, RLS policies, and auth/permission logic in NEXUS CMS.
---
# Supabase and RLS

1. Read `docs/adr/0004-tenancy-and-rls.md` and the existing migrations.
2. New table checklist: `organization_id` (+ `site_id` with composite FK to `sites(id, organization_id)`), RLS on, policies for select/insert/update/delete, indexes for each FK and common filter, `updated_at` trigger via the existing loop pattern, pgTAP test proving user from org B cannot read/write org A rows.
3. Permissions come from `role_permissions`. Add a permission row plus role grants in a migration rather than hardcoding role names in policies.
4. Use `(select auth.uid())` in policies for plan caching. Helpers are `SECURITY DEFINER`, `set search_path = ''`, in `private`.
5. Privileged multi-step operations are RPCs (`create_site`, `publish_entry`). Revoke execute from `anon` and `public` explicitly.
6. Server-owned columns: use column grants or triggers, not UI logic.
7. After the change: `supabase db reset`, `supabase test db`, regenerate types into `packages/database`.
