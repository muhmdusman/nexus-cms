# @nexus-cms/adapter-s3

`ObjectStorage` (from `@nexus-cms/core`) over the S3 API, with the AWS SDK v3. Works with AWS S3, Cloudflare R2, SeaweedFS, MinIO and other S3-compatible servers. One instance addresses one bucket.

```ts
import { S3ObjectStorage } from "@nexus-cms/adapter-s3";

const quarantine = new S3ObjectStorage({
  bucket: "nexus-quarantine",
  region: "us-east-1",
  endpoint: "http://127.0.0.1:8333", // omit for AWS S3
  publicEndpoint: "http://localhost:8333", // optional: origin browsers use for uploads
  forcePathStyle: true, // SeaweedFS, MinIO
  credentials: { accessKeyId: "...", secretAccessKey: "..." },
});
```

- `createUploadTarget({ key, contentType, sizeBytes, expiresInSeconds })` returns a presigned `PUT` URL that signs `Content-Type` and `Content-Length`, so the browser must upload exactly the declared type and size. It is signed for `publicEndpoint` when set.
- Keys are validated before every call. Failures throw `StorageError` with the operation, bucket, key and HTTP status.

In NEXUS the adapter is configured from `S3_*` variables in `@nexus-cms/runtime` (see [Configuration](../../docs/configuration.md#object-storage)).

## Tests

```sh
S3_ENDPOINT=http://127.0.0.1:8333 NEXUS_REQUIRE_S3=1 pnpm --filter @nexus-cms/adapter-s3 test
```

Runs the core `storageContract` and browser-style presigned upload tests against a real server, in a temporary bucket per run. Credentials default to the Compose values (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`). Without `S3_ENDPOINT` the suite is skipped.
