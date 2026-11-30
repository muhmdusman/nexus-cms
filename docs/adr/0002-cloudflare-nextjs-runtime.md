# ADR-0002: Next.js runtime on Cloudflare

Status: Proposed. Scope narrowed by ADR-0008: Cloudflare is an optional deployment target; the baseline is a Node server. Spike still gates the Cloudflare target (registry blocked in the authoring sandbox).

## Context

Options: vinext (Cloudflare's Vite-based reimplementation of the Next.js API) or the OpenNext Cloudflare adapter (runs real Next.js build output).

Evidence gathered by search on 2026-11-29 (full pages could not be fetched):

- vinext supports App Router, RSC, Server Actions, middleware, route handlers and ISR; the README reports about 94% of the Next.js 16 API surface with full or partial support. [GitHub](https://github.com/cloudflare/vinext)
- Cache Components (`"use cache"`) and Partial Prerendering are incomplete. [GitHub](https://github.com/cloudflare/vinext), [Cloudflare docs](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/)
- `npx vinext check` scans a project for known incompatibilities. [OpenReplay](https://blog.openreplay.com/vinext-nextjs-vite-alternative/)

## Decision

1. Adopt vinext as the first-choice path **only if** the spike passes.
2. Constraint now: do not use `"use cache"`, Cache Components or PPR. Use route-level `revalidate`/ISR, `fetch` caching and tag revalidation only as far as the spike confirms.
3. Spike acceptance: a Worker route that (a) reads a Supabase session through `@supabase/ssr` cookies, (b) renders a Server Component from a Supabase query, (c) runs a Server Action, (d) uses ISR with on-demand revalidation, (e) runs middleware for redirects. `vinext check` clean on `apps/web`.
4. If any of (a)-(e) fails and has no workaround, switch to the OpenNext Cloudflare adapter and record the failing feature here.

## Consequences

Keeping to documented Next.js APIs keeps both paths open.
