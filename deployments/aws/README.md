# AWS deployment (optional, CDK, TypeScript)

Status: **plan only, optional deployment target (ADR-0008).** No CDK code has been written or synthesized. Not needed for local development. It provides the S3, SQS, Lambda, GuardDuty and CloudFront adapters' infrastructure.

## Stack: `NexusMediaStack`

| Resource          | Configuration                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quarantine bucket | Block all public access, SSE-S3, enforce TLS, CORS allowing POST from the app origins only, lifecycle: expire objects after 1 day, abort incomplete multipart after 1 day |
| Processed bucket  | Private, versioning on, SSE-S3, enforce TLS, no public policy                                                                                                             |
| CloudFront        | Origin Access Control to processed bucket, response-headers policy, long cache on immutable variant keys                                                                  |
| Queue + DLQ       | Standard queue, visibility timeout at least 6x Lambda timeout, `maxReceiveCount` 5, DLQ retention 14 days                                                                 |
| S3 event          | `ObjectCreated:*` on quarantine to queue                                                                                                                                  |
| Worker Lambda     | Node 22, arm64, 1536 MB, 60 s, reserved concurrency set, SQS batch size 1, partial batch responses, Sharp bundled for the target arch                                     |
| Secrets           | Supabase service-role key read from Secrets Manager at cold start; never in env vars in plain text                                                                        |
| IAM               | Worker: `s3:GetObject` quarantine, `s3:PutObject` processed, SQS consume, secret read, logs. Presign user/role: `s3:PutObject` on `quarantine/*` only                     |
| Alarms            | DLQ depth greater than 0, Lambda errors, queue age, throttles; SNS topic                                                                                                  |
| Later             | MediaConvert role + EventBridge rule for video; GuardDuty Malware Protection or ClamAV image (open decision)                                                              |

## Tests (CDK assertions)

Buckets block public access; no wildcard IAM actions; DLQ attached; event notification present; alarms exist.

## Deploy

`cdk bootstrap`, then `cdk deploy` per environment with context for app origins. Requires AWS credentials (none in the authoring sandbox).
