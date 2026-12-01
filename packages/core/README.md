# @nexus-cms/core

Ports (interfaces) for every external dependency of NEXUS, adapters that need no third-party packages, the job worker, secret encryption, webhook signing, and contract test suites that every adapter must pass. No runtime dependencies.

Business logic in other packages depends only on these ports. Concrete adapters are chosen in `@nexus-cms/runtime`. See [ADR-0008](../../docs/adr/0008-provider-independence.md) and [Customization](../../docs/customization.md#writing-an-adapter).

## Ports

All exported as types from `@nexus-cms/core`:

| Port             | Methods                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `Database`       | `asUser(userId, fn)`, `asAnonymous(fn)`, `asService(fn)`, `close()`; `fn` receives a `Transaction` with `query(sql, params)` |
| `AuthProvider`   | `signUp`, `signIn`, `getSession`, `signOut`, `verifyEmail`, `resendVerification`, `requestPasswordReset`, `resetPassword`    |
| `ObjectStorage`  | `put`, `get`, `head`, `delete`, `copy`, `list`, `createUploadTarget`                                                         |
| `JobQueue`       | `enqueue`, `claim(limit, leaseMs)`, `extendLease(id, leaseMs)`, `complete`, `fail(id, error, { retryAt?, permanent? })`      |
| `MalwareScanner` | `name`, `scan({ filename, bytes })` → `clean`, `infected` or `error`                                                         |
| `EmailSender`    | `send({ to, subject, text, html? })`                                                                                         |
| `AssetDelivery`  | `publicUrl(key)`, `signedUrl(key, ttlSeconds)`, `purge(keys)`                                                                |
| `Cache`          | `get`, `set(key, value, { ttlSeconds?, tags? })`, `delete`, `invalidateTag`                                                  |
| `RateLimiter`    | `hit(key, limit, windowSeconds)` → allowed                                                                                   |

## Adapters

| Adapter                                              | Port                       | Notes                                                                                                                                                                                      |
| ---------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LocalAuthProvider`                                  | `AuthProvider`             | Password accounts (scrypt), sessions, email verification, password reset, external (OIDC) sign-in. Takes an `AuthStore` (`MemoryAuthStore` here, `PostgresAuthStore` in adapter-postgres). |
| `LocalFsStorage`                                     | `ObjectStorage`            | Files on disk; HMAC-signed upload URLs accepted by `acceptUpload`. Development only.                                                                                                       |
| `LocalAssetDelivery`                                 | `AssetDelivery`            | `/assets/...` URLs, signed URLs with `verifySigned`. Refuses public URLs for originals.                                                                                                    |
| `MemoryJobQueue`, `MemoryCache`, `MemoryRateLimiter` | queue, cache, rate limiter | Single process; used in tests.                                                                                                                                                             |
| `ConsoleEmailSender`, `MemoryEmailSender`            | `EmailSender`              | Print to the log; collect in memory (tests).                                                                                                                                               |
| `ClamAvScanner`                                      | `MalwareScanner`           | clamd `INSTREAM` over TCP.                                                                                                                                                                 |
| `NoopScanner`                                        | `MalwareScanner`           | Scans nothing. Requires `{ iUnderstandThisDoesNotScan: true }` and throws in production.                                                                                                   |

## Utilities

- `JobWorker({ queue, handlers, log?, leaseMs?, batchSize?, backoffMs?, now? })`: `start(pollMs)`, `runOnce()`, `stop()`. Defaults: 60 s lease, 10 jobs per batch, backoff `min(2^attempt, 300)` seconds. While a batch runs, the worker calls `extendLease` for each unfinished job of the batch every `leaseMs / 3` (at least 250 ms). Throw `PermanentJobError` to stop retries.
- `SecretBox(hexKey)`: AES-256-GCM `seal`/`open`, format `v1.<iv>.<tag>.<ciphertext>` (base64url). The key is 64 hex characters.
- `signWebhook(secret, body, timestamp)` and `verifyWebhookSignature(secret, header, body, options?)`: `t=<seconds>,v1=<hex HMAC-SHA256 of "t.body">`, 300 s tolerance. Same argument order as the SDK's function.
- `Result`, `ok`, `err`, object key validation helpers.

## Contract suites

`@nexus-cms/core/testing` exports `storageContract`, `queueContract`, `scannerContract`, `cacheContract`, `authContract`, `rateLimiterContract` and `localAuthStoreContract`. They use `node:test`:

```ts
import { queueContract } from "@nexus-cms/core/testing";
import { MemoryJobQueue } from "@nexus-cms/core";

queueContract("memory", async (clock) => ({
  queue: new MemoryJobQueue({ now: () => clock.now }),
  cleanup: async () => {},
}));
```

## Tests

`pnpm --filter @nexus-cms/core test` (`node --test`). The real ClamAV test runs when `CLAMAV_HOST` is set; `NEXUS_REQUIRE_CLAMAV=1` makes it mandatory.
