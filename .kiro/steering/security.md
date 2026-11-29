---
inclusion: always
---
# NEXUS CMS: security rules

- Authorization is enforced in Postgres (RLS) first; server policies mirror it; the UI only hides things.
- Every new table: RLS enabled, `organization_id`, composite site FK, policies per operation, a cross-tenant denial test.
- The Supabase service-role key and AWS credentials exist only in server/worker/Lambda environments. Never in `NEXT_PUBLIC_*`, client bundles, logs, or the repo.
- Uploads go only to the private quarantine bucket via presigned POST with size and content-type conditions. Originals are never served publicly. Asset becomes `READY` only after every processing step succeeds.
- Stored editor documents are validated against an allow-list schema and rendered through an allow-list renderer. No raw stored HTML into `dangerouslySetInnerHTML`.
- SVG uploads are sanitized or rejected. URLs in content are limited to http, https, mailto, tel.
- Webhooks: HTTPS only, HMAC-SHA256 signature with timestamp, secrets in Vault.
- Cookies: `HttpOnly`, `Secure`, `SameSite=Lax`. State-changing routes verify origin.
- Never cache tenant-private or preview responses publicly (`Cache-Control: private, no-store`).
- Rate-limit auth, upload-session and invitation endpoints.
