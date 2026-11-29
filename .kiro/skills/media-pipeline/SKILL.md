---
name: media-pipeline
description: Work on uploads, AWS CDK infrastructure, the processing Lambda, Sharp variants, and media status handling.
---
# Media pipeline

Read `docs/adr/0005-media-pipeline.md` first.

- Core logic lives in `packages/media` as pure functions behind interfaces (`ObjectStore`, `MediaRepository`, `Scanner`). Lambda and tests supply implementations.
- Idempotency key: `bucket/key/versionId`. Duplicate and out-of-order events must be safe.
- Validation order: size, extension allow-list, magic bytes, MIME match, container checks (zip ratio), pixel limit, scan, then process.
- Never mark `READY` until all variants are stored and the DB transaction commits. Failures choose `REJECTED` (bad file, no retry) or `FAILED` (retry).
- IAM: worker may `GetObject` on quarantine, `PutObject` on processed, consume its queue, nothing else. Presign credentials can only `PutObject` under `quarantine/`.
- Required tests: wrong magic bytes, oversized image, decompression bomb, SVG with script, duplicate event, corrupt image, partial failure then retry, permission denial on session creation.
