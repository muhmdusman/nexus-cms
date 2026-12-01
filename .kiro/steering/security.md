---
inclusion: always
---

# NEXUS CMS: security rules

- Authorization is enforced in Postgres (RLS) first; server policies mirror it; the UI only hides things.
- Every new table: RLS enabled, `organization_id`, composite site FK, policies per operation, a cross-tenant denial test.
- Service-role database credentials, storage keys, and any provider credentials exist only in server and worker environments. Never in `NEXT_PUBLIC_*`, client bundles, logs, or the repo.
- Uploads go only to the private quarantine area via a signed upload target with size and content-type limits. Nothing is processed or delivered until the malware scanner returns `clean` (`error` is never a pass). Originals are never served publicly. An asset becomes `READY` only after every processing step succeeds.
- Stored editor documents are validated against an allow-list schema and rendered through an allow-list renderer. No raw stored HTML into `dangerouslySetInnerHTML`.
- SVG uploads are sanitized or rejected. URLs in content are limited to http, https, mailto, tel.
- Webhooks: HTTPS only, HMAC-SHA256 signature with timestamp. Signing secrets are encrypted at rest by the app (`NEXUS_SECRETS_KEY`).
- Cookies: `HttpOnly`, `Secure`, `SameSite=Lax`. State-changing routes verify origin.
- Never cache tenant-private or preview responses publicly (`Cache-Control: private, no-store`).
- Rate-limit auth, upload-session and invitation endpoints.
