---
name: media-pipeline
description: Work on uploads, storage adapters, the media worker, Sharp variants, scanning, and media status handling.
---

# Media pipeline

Read `docs/adr/0005-media-pipeline.md` and `docs/adr/0008-provider-independence.md` first.

- Logic lives in `packages/media` behind ports from `@nexus-cms/core` (`ObjectStorage`, `JobQueue`, `MalwareScanner`). The worker (`apps/worker`) is a thin entry point; any future Lambda or container entry point must be one too.
- Job `media.process` is idempotent. Key: upload id plus object version or etag. Duplicate and late deliveries must be safe.
- Order: size, extension allow-list, magic bytes, declared-vs-detected MIME, container checks (zip ratio), pixel limit, scan, then process.
- Only a `clean` verdict continues. `infected` and `error` never produce a deliverable asset.
- Never mark `READY` until all variants are stored and the database transaction commits. Bad file means `REJECTED` (no retry, `PermanentJobError`). Infrastructure failure means `FAILED` and a retry.
- Only `processed/` keys are deliverable. Quarantine is never publicly readable.
- New storage or queue adapter: pass the port's contract suite in `@nexus-cms/core/testing`.
- Required tests: wrong magic bytes, oversized image, decompression bomb, SVG with script, duplicate job, corrupt image, scanner error blocks processing, partial failure then retry, permission denial on session creation.
