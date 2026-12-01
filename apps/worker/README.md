# @nexus-cms/worker

The background worker. It reads the same configuration as the web app (`.env` at the repository root, via `node --env-file-if-exists`) and builds its container with `@nexus-cms/runtime`.

```sh
pnpm worker                                 # from the root: run until stopped
pnpm --filter @nexus-cms/worker drain       # run due schedules, process every queued job, exit
node apps/worker/src/main.ts                # what the Docker image runs
```

| Work                                                     | How often                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------- |
| `media.process` jobs: validate, scan and process uploads | as queued (poll every `WORKER_POLL_MS`, default 1000 ms, when idle) |
| `webhook.deliver` jobs: signed webhook deliveries        | as queued                                                           |
| Scheduled publish and unpublish                          | every 20 s and at startup                                           |
| Abandoned upload cleanup                                 | every 10 minutes                                                    |
| Rate-limit bucket sweep (Postgres limiter)               | every 15 minutes                                                    |
| Orphaned processed files                                 | every 6 hours                                                       |

It also emits `media.ready` webhooks after processing and `entry.published` / `entry.unpublished` after scheduled actions.

- Logs are one JSON object per line with `time`, `service: "nexus-worker"`, `level` and `msg`.
- At startup it warns when `SCANNER_DRIVER=noop` and when ffmpeg is missing.
- `SIGTERM`/`SIGINT` finish the current batch and exit 0. An invalid configuration exits 2.
- Several workers can run at once.

See [Architecture](../../docs/architecture.md#worker) and [Deployment](../../docs/deployment.md#scaling). The worker has no tests of its own; its handlers are tested in `@nexus-cms/media` and `@nexus-cms/content`.
