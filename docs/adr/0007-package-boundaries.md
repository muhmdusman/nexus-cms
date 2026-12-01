# ADR-0007: Package boundaries

Status: Accepted

A package is created when its first consumer is implemented, not in advance. Each has a published `exports` map and no imports from `apps/*`.

Dependency direction (no cycles): `config` -> `schemas` -> `database`, `auth`, `editor`, `seo`, `media` -> `blocks` -> `ui`/`themes` -> `apps/*`. `sdk` and `hooks` wrap `database`/`auth` for external consumers.

Rules:

- `schemas` has no runtime dependencies other than Zod.
- `seo`, `ui`, and `editor` must be installable without `database` or `auth`.
- Provider code (Supabase, S3) sits behind interfaces in `media` and `auth`; the core logic takes the interface.
- Browser bundles must not import `auth/server-admin`; enforced by an ESLint `no-restricted-imports` rule.
