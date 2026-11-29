# AGENTS.md

Guidance for AI agents and humans working in this repository. Read `PROJECT.md` first for status and decisions.

## Ground rules

1. Report real status. "Written" is not "working". Do not tick off anything that has not been run.
2. Do not change the stack (see `.kiro/steering/tech.md`) without a new ADR in `docs/adr/`.
3. Every schema change is a new migration file. Never edit an applied migration.
4. Every tenant-owned table needs `organization_id`, `site_id` where site-owned, a composite FK to `sites(id, organization_id)`, RLS enabled, and a test in `database/tests/`.
5. Server-side validation with Zod at every trust boundary. Never trust client role or tenant claims.
6. Secrets only via env/Worker secrets/Secrets Manager. Privileged database access (service role) lives in server-only modules and must never be imported by client components.
7. No mock data in product code, no inert buttons, no fake integrations.
8. Add dependencies only with a stated reason in the PR description.

## Ownership (logical agents)

| Agent | Owns | Skill file |
| --- | --- | --- |
| Architect | ADRs, package boundaries, PROJECT.md | n/a |
| Data | `database/`, `packages/database`, RLS tests | `.kiro/skills/database-rls/SKILL.md` |
| Auth | auth adapters, auth flows in `apps/web` | `.kiro/skills/database-rls/SKILL.md` |
| Editor | `packages/editor`, `packages/blocks` | `.kiro/skills/editor/SKILL.md` |
| Media | `packages/media`, `deployments/aws` | `.kiro/skills/media-pipeline/SKILL.md` |
| SEO | `packages/seo` | `.kiro/skills/seo-engine/SKILL.md` |
| UI | `packages/ui`, `packages/themes` | `.kiro/skills/ui-components/SKILL.md` |
| QA | Vitest, Playwright, CI | n/a |

## Definition of done

Implementation exists, types pass, tests pass (including authorization-failure cases), error states handled, security implications noted, docs updated, integration verified. State which of these were actually run.

## Commands (once the toolchain is installed)

```
pnpm install
pnpm typecheck && pnpm test
pnpm infra:up      # starts services and applies migrations
pnpm db:migrate    # apply new migrations (non-destructive)
pnpm db:reset      # DESTROYS local data, then migrates
```
