# @nexus-cms/runtime

Configuration loading and the composition root. This is the only package that names concrete adapters.

```ts
import {
  ConfigError,
  createContainer,
  getContainer,
  loadConfig,
} from "@nexus-cms/runtime";

const container = createContainer(loadConfig(process.env)); // or getContainer() for one per process
await container.db.asUser(userId, (tx) => tx.query("select 1"));
```

- `loadConfig(env)` validates every variable with Zod, applies defaults, derives `NEXUS_ENV`, and checks the production rules. It throws `ConfigError` whose `problems` array lists everything that is wrong.
- `createContainer(config)` builds: `db` (`PgDatabase`), `auth` (`LocalAuthProvider` with `PostgresAuthStore`), `email`, `quarantine` and `processed` storage, `queue`, `scanner`, `delivery`, `cache`, `rateLimiter`, `secrets` (`SecretBox`), `video`, `webhookPolicy`, `oidc` (or null), `mediaDeps`, `uploadLimits`, `localUploads` (only for `STORAGE_DRIVER=local-fs`) and `close()`.
- `getContainer(env = process.env)` caches one container on `globalThis`, so it survives Next.js hot reloads.

Every variable, its default and its production rule are listed in [Configuration](../../docs/configuration.md). To add a provider, see [Customization](../../docs/customization.md#writing-an-adapter).

## Tests

`pnpm --filter @nexus-cms/runtime test` checks the configuration rules (production refuses example secrets, the noop scanner, local file storage, plain HTTP, unverified email, console email, partial OIDC settings).
