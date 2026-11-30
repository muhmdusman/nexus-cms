# @nexus-cms/adapter-postgres

PostgreSQL adapters for `@nexus-cms/core` ports, and the migration runner. Uses `pg`.

| Export                                                                   | Implements                                                                           |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `PgDatabase({ connectionString?, pool?, max? = 10 })`                    | `Database`                                                                           |
| `PostgresJobQueue({ db })`                                               | `JobQueue` (table `background_jobs`)                                                 |
| `PostgresAuthStore({ db })`                                              | `AuthStore` for `LocalAuthProvider` (tables `users`, `auth_sessions`, `auth_tokens`) |
| `PostgresRateLimiter({ db })`                                            | `RateLimiter` (function `rate_limit_hit`, plus `sweep()` to delete old buckets)      |
| `runMigrations({ connectionString, directory, log? })`, `MigrationError` | Migration runner                                                                     |

## Identity and Row Level Security

Every `PgDatabase` call runs in its own transaction and sets the caller identity first:

- `asUser(userId, fn)`: `set_config('request.jwt.claims', '{"sub":"<userId>","role":"authenticated"}', true)` and `set local role authenticated`. The user id must be a UUID.
- `asAnonymous(fn)`: `set local role anon`.
- `asService(fn)`: `set local role service_role` (bypasses RLS; server-side code only).

The connecting role must be a member of `anon`, `authenticated` and `service_role`. See [Database](../../docs/database.md).

## Job queue

Jobs are claimed with a lease (`lease_until`); expired leases can be claimed again. `extendLease(id, leaseMs)` moves `lease_until` forward for a job that is still running and returns `false` if the job is no longer leased (completed, failed, or the lease already expired). A job has `max_attempts` (1-50, default 5); after the last failed attempt, or a permanent failure, it becomes `dead`. `idempotency_key` is unique among jobs that are not dead, so enqueueing a duplicate returns the existing job (`deduplicated: true`).

## Migrations

```sh
pnpm --filter @nexus-cms/adapter-postgres migrate   # same as `pnpm db:migrate` at the root
```

The CLI (`src/migrate-cli.ts`) reads `MIGRATE_DATABASE_URL` or `DATABASE_URL` and the directory from its argument, `MIGRATIONS_DIR`, or `database/migrations`. It records files in `public.schema_migrations` with a SHA-256 checksum, holds an advisory lock, applies each file in its own transaction, and refuses to continue if an applied file was changed or removed. See [Local development](../../docs/local-development.md#migrations).

## Tests

```sh
DATABASE_URL=postgresql://nexus:nexus_dev_password@127.0.0.1:54322/nexus NEXUS_REQUIRE_DB=1 pnpm --filter @nexus-cms/adapter-postgres test
```

Runs the core contract suites (auth, auth store, queue, rate limiter) against the database and the migration runner tests on throwaway databases (needs `CREATEDB`). Without `DATABASE_URL` the suites are skipped.
