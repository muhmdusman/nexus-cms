# ADR-0005: Media pipeline

Status: Generalized by ADR-0008 (ports for storage, queue, scanner). AWS S3/SQS/Lambda/GuardDuty are optional adapters. Scanner choice resolved: ClamAV default for self-hosting, GuardDuty optional, Noop dev-only.

## Flow

1. Browser asks the web app for an upload session (Zod-validated: filename, MIME, size, site).
2. Server checks `media.upload` via RLS by inserting a `media_uploads` row with the user's JWT. If the insert is denied, no URL is issued.
3. Server returns a presigned **POST** (not PUT) for `quarantine/<org>/<upload>/<file>` with `content-length-range` and exact `Content-Type` conditions, expiry 15 minutes.
4. S3 `ObjectCreated` event goes to SQS. Failures go to a DLQ after N receives.
5. Lambda worker (batch size 1, partial batch responses):
   - Claims the job by inserting into `media_processing_jobs` with `idempotency_key = bucket/key/versionId`. Unique violation means duplicate or retry: if already `succeeded`, ack; if `running` and fresh, defer.
   - Validates: size, extension allow-list, magic bytes, declared-vs-detected MIME, image dimension cap (decoded pixels, set Sharp `limitInputPixels`), ZIP entry count/expansion ratio for OOXML, SVG sanitization (strip script, event handlers, external refs), malware scan.
   - Generates variants, writes to `processed/<org>/<site>/<media>/<variant>/`, computes SHA-256.
   - Only after **all** objects are written: one transaction creates variants and sets the asset `READY`. Any failure sets `REJECTED` (policy violation) or `FAILED` (retryable/infra).
6. Originals are copied privately to `processed/.../original/` and never served publicly.
7. Public delivery: CloudFront with Origin Access Control to the processed bucket; only variant prefixes of assets with `is_public` are routable (key layout carries no secrets; publish step flips `is_public`). Private media uses short-lived signed URLs.

## Abandoned uploads

S3 lifecycle expires `quarantine/` after 1 day; a scheduled job marks `PENDING_UPLOAD` rows past `expires_at` as `FAILED`.

## Open decision: malware scanning

- ClamAV in a container-image Lambda: self-hosted, you maintain signature refresh.
- GuardDuty Malware Protection for S3: managed, results arrive as EventBridge events, adds an async step before processing.
  Either way, processing must not start until the scan verdict is clean. Decision requested from the owner.

## Video

Out of the first slice. Worker submits a MediaConvert job and returns; EventBridge completion event finalizes the asset. No long video work in Lambda.
