# Contributing

Thank you for helping. By contributing you agree your work is licensed under the Apache License 2.0.

## Setup

See the quick start in the [README](README.md). Run `pnpm infra:up` before integration tests.

## Rules of the road

- Business logic depends on ports from `@nexus-cms/core`, never on a provider SDK (see [ADR-0008](docs/adr/0008-provider-independence.md)). Provider code lives in `packages/adapter-*` and the composition root in `packages/runtime`.
- A new adapter must pass the contract suite for its port (`@nexus-cms/core/testing`).
- Database changes are new files in `database/migrations`. Never edit one that has been released. Every table needs Row Level Security and a test in `database/tests/rls.sql` that proves another tenant cannot read or write it.
- Validate input with Zod at every trust boundary. Do not add a dependency without saying why in the pull request.
- Security-relevant behavior needs a test that fails when the protection is removed.
- Keep commits small and descriptive. CI must pass: `pnpm typecheck`, unit tests, database tests and the browser test.

## Checks before opening a pull request

```sh
pnpm typecheck && pnpm test
pnpm test:db
pnpm e2e
```
