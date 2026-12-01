# Media

NEXUS accepts images, videos and PDFs. Every file goes to private quarantine storage first, is identified by its content, checked against limits, scanned for malware, and processed by the worker before anyone can use it. Originals are never served publicly. The design is in [ADR-0005](adr/0005-media-pipeline.md); the code is in `packages/media/src`, `apps/web/src/app/api/uploads`, `apps/web/src/app/assets` and `apps/web/src/app/api/media`.

## Upload flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Web app
  participant Q as Quarantine storage
  participant K as Worker
  participant P as Processed storage
  B->>W: POST /api/uploads {siteId, filename, mimeType, sizeBytes}
  W-->>B: {uploadId, target: {url, method: PUT, headers}}
  B->>Q: PUT file (signed for exact type and size, 15 min)
  B->>W: POST /api/uploads/{id}/complete
  W->>Q: HEAD (size check)
  W->>W: enqueue media.process
  K->>Q: read file
  K->>K: sniff, limits, SVG/PDF checks, scan
  K->>P: write original + variants
  B->>W: GET /api/uploads/{id} (poll)
  W-->>B: {status: READY, assetId}
```

1. **Create a session:** `POST /api/uploads` with JSON `{ siteId, filename (1-255), mimeType (1-100), sizeBytes }`. The request needs a session cookie and an `Origin` header equal to the app origin. Limit: 60 per user per minute.
   - The filename is cleaned (path parts and control characters removed, last 120 characters kept).
   - The extension must be supported, and `mimeType` must match it ("the file type does not match its extension").
   - The size must be within the limit for its kind.
   - The database checks that you may upload to the site (`media.upload`).
   - The response is `{ uploadId, target: { url, method: "PUT", headers } }`.
2. **Upload:** the browser `PUT`s the file to `target.url` with the given `Content-Type`. For S3 this is a presigned URL that signs `Content-Type` and `Content-Length` and expires after 15 minutes. With `STORAGE_DRIVER=local-fs` it is `PUT /api/storage/upload` on the app, signed with HMAC-SHA256. The object key is `quarantine/<organizationId>/<uploadId>/<filename>`.
3. **Complete:** `POST /api/uploads/<id>/complete`. Only the uploader can complete. The server checks that the object exists and that its size equals the declared size (otherwise the object is deleted and the upload is rejected). It then enqueues the job `media.process` with idempotency key `media.process:<uploadId>` and returns `202 {"status":"UPLOADED"}`.
4. **Poll:** `GET /api/uploads/<id>` returns `{ status, assetId, rejectionReason }`. The dashboard polls with a growing delay for up to 3 minutes (15 minutes for videos).

Statuses: `PENDING_UPLOAD`, `UPLOADED`, `PROCESSING`, `READY`, `REJECTED` (the file failed a check, with a reason) and `FAILED` (processing broke, for example the scanner was unreachable on every attempt).

## Accepted files

| Kind     | Extensions                                                | Detected by                                                                                                                    |
| -------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Image    | `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.svg` | PNG, JPEG, GIF and WebP signatures; ISO-BMFF `ftyp` brand `avif`/`avis`; SVG root element                                      |
| Video    | `.mp4`, `.m4v`, `.mov`, `.webm`                           | ISO-BMFF `ftyp` brands for MP4 (`isom`, `mp41`, `mp42`, `avc1`, `M4V `, ...) and `qt  ` for MOV; EBML header containing `webm` |
| Document | `.pdf`                                                    | `%PDF-`                                                                                                                        |

The worker reads the first bytes of the file and decides its type from the content alone. The upload is rejected when:

- the content is not a supported type: "unsupported or unrecognized file type",
- the extension does not match the content: "file extension does not match its content (<type>)",
- the declared type does not match the content: "declared type <type> does not match its content (<type>)".

So a file named `photo.png` that contains HTML is rejected.

### SVG

SVG files are not sanitized. They are rejected if they contain any of: `<script>`, `<foreignObject>`, `<iframe>`/`<embed>`/`<object>`/`<audio>`/`<video>`, event-handler attributes (`on...=`), `javascript:` or `data:text/html` URLs, XML entity declarations or an internal DTD, `<use>` pointing outside the document, `<image>` that is not an inline PNG/JPEG/GIF/WebP data URL, external `url(...)` references, or CSS `@import`. The reason reads "SVG contains a <script> element" and so on.

A clean SVG is rasterized (at 144 DPI) into the normal image variants. The SVG itself stays private.

### PDF

PDFs are rejected if they have no `%%EOF` marker in the last 2048 bytes ("PDF is truncated or corrupt"), or contain `/JavaScript` or `/JS`, `/Launch`, `/EmbeddedFile(s)`, `/RichMedia` or `/XFA`. These checks look at the raw bytes; content hidden in compressed object streams is not inspected, and encrypted PDFs are not detected. The page count is recorded. The file is stored unchanged.

## Limits

| Limit                            | Default              | Setting                                      |
| -------------------------------- | -------------------- | -------------------------------------------- |
| Image size                       | 25 MiB               | `MAX_UPLOAD_BYTES`                           |
| Video size                       | 200 MiB              | `MAX_VIDEO_UPLOAD_BYTES`                     |
| PDF size                         | 25 MiB               | `MAX_DOCUMENT_UPLOAD_BYTES`                  |
| Video duration                   | 900 s                | `MAX_VIDEO_SECONDS`                          |
| Pixels (images and video frames) | 100,000,000          | code only (`DEFAULT_POLICY` in `process.ts`) |
| Video output height              | 1080                 | code only                                    |
| Title / alt text                 | 200 / 300 characters |                                              |

Size limits are checked when the session is created, again on completion against the stored object, and again by the worker.

## Malware scanning

The worker scans every file after the type and size checks and before decoding it.

- `SCANNER_DRIVER=clamav`: the file is streamed to clamd (`INSTREAM`, 30 s timeout). A detection rejects the upload with "malware detected: <signature>". A scanner error (unreachable, timeout, file larger than the limit) fails the job, which is retried with backoff (up to 5 attempts) and then marked `FAILED`.
- `SCANNER_DRIVER=noop` scans nothing. It is allowed only in development and refused in production.

clamd's default `StreamMaxLength` is 25 MB. Videos larger than that fail scanning until you raise `StreamMaxLength` in the ClamAV configuration to at least `MAX_VIDEO_UPLOAD_BYTES`.

ClamAV is signature based. The pipeline also re-encodes images and never serves originals, so a clean verdict is one layer of several.

## Images

Sharp decodes the image (with a pixel limit), applies EXIF rotation, uses the first frame of animations, and writes these variants in WebP (quality 80) and AVIF (quality 50):

| Variant     | Size                           |
| ----------- | ------------------------------ |
| `thumbnail` | 160 × 160, cropped to a square |
| `small`     | fits in 480 px wide            |
| `medium`    | fits in 960 px wide            |
| `large`     | fits in 1920 px wide           |

Images are never enlarged. Metadata (EXIF, GPS) is not copied to the variants. The original is kept privately as `original`. Alt text defaults to the file name without extension, with `-` and `_` replaced by spaces; edit it in the media library.

## Videos

Requires `VIDEO_DRIVER=ffmpeg` (the default) and `ffmpeg`/`ffprobe` on the worker. The `worker` Docker image includes them.

1. `ffprobe` reads the file. It must contain a video stream with a positive duration. Longer than `MAX_VIDEO_SECONDS`: "videos may be at most N seconds long".
2. `ffmpeg` transcodes to H.264 (`libx264`, preset `veryfast`, CRF 23, `yuv420p`) with AAC audio at 128 kbit/s, scales down to at most 1080 px high, moves the index to the front (`+faststart`) and strips metadata. Timeout: 10 minutes. There is no bitrate or output size cap beyond CRF.
3. A poster frame (at 1 second, or half the duration for shorter videos) becomes WebP `thumbnail`, `small`, `medium` and `poster` variants.

Stored outputs: `original`, `video` (`video.mp4`) and the poster variants. With `VIDEO_DRIVER=disabled`, sessions for videos are refused with "video uploads are not enabled on this server".

## Storage layout

| Bucket                              | Keys                                                                                                                                                        | Who reads                               |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Quarantine (`S3_QUARANTINE_BUCKET`) | `quarantine/<org>/<upload>/<file>`, deleted after processing                                                                                                | The web app (size check) and the worker |
| Processed (`S3_PROCESSED_BUCKET`)   | `processed/<org>/<site>/<asset>/<variant>/<file>`, for example `.../medium/image.webp`, `.../video/video.mp4`, `.../file/<name>.pdf`, `.../original/<name>` | The web app, which serves them          |

Both buckets are private. Browsers never read from storage directly; they only upload to quarantine with a presigned URL.

## Delivery and privacy

There are two routes:

**`GET /assets/<key>`** serves `processed/` files to anyone, but only when:

- the variant belongs to an asset that is `READY` and public (`is_public`), and the variant is not `original`; or
- the URL carries a valid signature (`?exp=...&sig=...`, HMAC with `NEXUS_SIGNING_SECRET`).

Public responses send `Cache-Control: public, max-age=86400, stale-while-revalidate=604800` and an `ETag`. Signed responses send `Cache-Control: private, no-store` and `Content-Disposition: attachment`. All responses send `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`. Byte ranges are supported (video seeking).

**`GET /api/media/<assetId>/<variant>`** is for signed-in members (dashboard previews, private downloads). Variants: `thumbnail`, `small`, `medium`, `large`, `poster` (with `?format=webp` or `avif`), `video` and `file`. `original` is never served. Access follows the database permissions (`media.read`). Responses are `Cache-Control: private, max-age=300`, sandboxed, with `Cross-Origin-Resource-Policy: same-origin`; `file` downloads as an attachment.

**When is an asset public?** New assets are private. Publishing an entry marks the `READY` assets it references as public: images, videos and files in the body, the featured image, the social image, media inside inline blocks, and media inside the reusable blocks the entry embeds. Saving a reusable block that a published entry embeds also makes the `READY` media it now references public. Assets stay public after the entry is unpublished. Users with `media.manage` can also change `is_public` directly in the database through their permissions; the UI does not offer it.

Unprocessed or rejected uploads are never reachable by anonymous users.

## Media library

`/dashboard/sites/<siteId>/media`:

- Upload by drag and drop or file picker, with progress.
- Grid or list view, search by file name, title or alt text, filter by kind (image, video, document) and status (ready, processing, failed).
- The details page shows a preview, status, the rejection reason for rejected or failed files, variants, metadata, and **Used in** (entries that reference the file). Edit the title and the alt text (needs `media.manage`).

## Deleting media

Users with `media.manage` can delete an asset from its details page. Deletion is refused while a live published version, the site settings (logo, default social image), or a reusable block embedded by a live published version reference it: "This file is used by published content or the site settings. Remove it there first." Drafts that reference the asset do not block deletion; publishing them later fails until the reference is removed.

Deleting removes the database rows and every stored object of the asset (variants and original, plus any quarantine copy left over), and writes `media.delete` to the audit log. The dashboard then queues the `media.deleted` webhook event with `assetId` and `filename` ([API](api.md#webhooks)); if queueing fails, the deletion still stands and the error is logged.

Cleanup jobs in the worker:

- Every 10 minutes: uploads still `PENDING_UPLOAD`, `UPLOADED` or `PROCESSING` after 24 hours are marked `FAILED` ("upload did not complete") and their quarantine object is deleted (up to 100 per run).
- Every 6 hours: objects under `processed/` older than 24 hours with no `media_variants` row are deleted.

The worker deletes the quarantine object as soon as an upload is processed or rejected.
