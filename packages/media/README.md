# @nexus-cms/media

Upload sessions, file validation and the processing pipeline for images (Sharp), videos (ffmpeg) and PDFs, plus the media library services and cleanup jobs.

| Function                                                    | Runs in | Purpose                                                                                                                                                         |
| ----------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createUploadSession(deps, input)`                          | web     | Checks extension, declared type and size, inserts `media_uploads` under RLS, returns `{ uploadId, target }`                                                     |
| `completeUpload(deps, { userId, uploadId })`                | web     | Checks the stored object's size, enqueues `media.process`                                                                                                       |
| `getUploadStatus(db, { userId, uploadId })`                 | web     | Status, asset id, rejection reason                                                                                                                              |
| `createMediaProcessHandler(mediaDeps, { onReady? })`        | worker  | Job handler for `MEDIA_PROCESS_JOB` (`"media.process"`)                                                                                                         |
| `processUpload(mediaDeps, uploadId)`                        | worker  | Sniff type (`detectType`), size and pixel limits, SVG (`findSvgProblem`) and PDF (`findPdfProblem`) checks, malware scan, variants, `READY`/`REJECTED`/`FAILED` |
| `listMedia`, `getMediaDetail`, `updateMedia`, `deleteMedia` | web     | Library; deletion is refused while live content uses the asset                                                                                                  |
| `cleanupAbandonedUploads`, `cleanupOrphanedFiles`           | worker  | Periodic cleanup                                                                                                                                                |

- `DEFAULT_POLICY`: 25 MiB images, 200 MiB videos, 25 MiB documents, 900 s video, 100,000,000 pixels, 1080 px video height, WebP and AVIF output. `@nexus-cms/runtime` overrides the sizes and duration from `MAX_*` variables.
- `DEFAULT_VARIANTS`: `thumbnail` 160×160 (cover), `small` 480, `medium` 960, `large` 1920 (inside, never enlarged).
- `FfmpegVideoProcessor({ ffmpegPath, ffprobePath })` transcodes to H.264/AAC MP4 with a poster frame; `DisabledVideoProcessor` refuses videos.
- `PostgresMediaRepository({ db })` and `MemoryMediaRepository` store processing results.

The whole pipeline is described in [Media](../../docs/media.md).

## Tests

```sh
DATABASE_URL=postgresql://nexus:nexus_dev_password@127.0.0.1:54322/nexus NEXUS_REQUIRE_DB=1 NEXUS_REQUIRE_FFMPEG=1 pnpm --filter @nexus-cms/media test
```

Unit tests (detection, limits, corrupt files, SVG, scanner gate, retries) always run. The Postgres end-to-end and library tests need `DATABASE_URL`; the video tests need `ffmpeg` on `PATH`.
