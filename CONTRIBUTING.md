# Contributing

Thank you for helping. By contributing you agree your work is licensed under the Apache License 2.0.

## Setup

Follow [docs/installation.md](docs/installation.md), then [docs/local-development.md](docs/local-development.md) for services, tests and migrations. Run `pnpm infra:up` before integration tests.

## Rules of the road

- Business logic depends on ports from `@nexus-cms/core`, never on a provider SDK (see [ADR-0008](docs/adr/0008-provider-independence.md)). Provider code lives in `packages/adapter-*` and the composition root in `packages/runtime`.
- A new adapter must pass the contract suite for its port (`@nexus-cms/core/testing`). See [docs/customization.md](docs/customization.md#writing-an-adapter).
- Database changes are new files in `database/migrations`. Never edit one that has been applied anywhere; the migration runner refuses to run if you do. Every table needs Row Level Security and a test in `database/tests/rls.sql` that proves another tenant cannot read or write it.
- Validate input with Zod at every trust boundary. Do not add a dependency without saying why in the pull request.
- Security-relevant behavior needs a test that fails when the protection is removed.
- Integration tests that need a service skip without it; add a `NEXUS_REQUIRE_*` flag so CI fails instead of skipping.
- Update the docs in `docs/` when behavior, configuration or routes change. Every statement there should match the code.
- Format with Prettier (`.prettierrc.json`, `pnpm format`) and lint with ESLint (`eslint.config.mjs`, `pnpm lint`). See [docs/local-development.md](docs/local-development.md#tests).
- Keep commits small and descriptive. CI must pass: type checks, lint, format check, unit tests of every package, integration and database tests, and the browser tests.

## Checks before opening a pull request

```sh
pnpm typecheck && pnpm lint && pnpm format:check   # pnpm format fixes formatting
pnpm test                                           # every package; service suites skip without their service
pnpm test:db
pnpm e2e                                            # app and worker must be running
```
