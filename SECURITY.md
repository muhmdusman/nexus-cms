# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub's "Report a vulnerability" (Security tab of the repository) instead of a public issue. Include the affected version or commit, steps to reproduce, and the impact you see. We aim to acknowledge reports within a few days.

## Design summary

- Tenant isolation is enforced in PostgreSQL (Row Level Security on every table, composite foreign keys, role-rank and last-admin triggers), not only in application code. SQL tests in `database/tests/rls.sql` run in CI. See [docs/database.md](docs/database.md).
- Anonymous visitors and the delivery API read only immutable published snapshots, through `SECURITY DEFINER` functions. They have no table access to drafts.
- Uploads go to private quarantine storage, are identified by content, size- and pixel-limited, checked for active SVG and PDF content, scanned, and re-encoded. Only non-original variants of assets referenced by published content are publicly deliverable. Originals stay private.
- The editor document is validated against an allow-list on save and on read, and rendered through React with no stored HTML. Embeds are limited to YouTube (privacy mode) and Vimeo.
- Production configuration refuses example secrets, the noop scanner, local file storage, console email, disabled email verification, insecure webhooks and plain HTTP.
- Sessions, email tokens, invitations and API keys are random values stored only as SHA-256 hashes. Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` on https. Webhook secrets are encrypted with AES-256-GCM.
- Pages get a Content-Security-Policy with per-request nonces, `frame-ancestors 'none'` and `object-src 'none'`, plus `nosniff`, `X-Frame-Options: DENY` and a strict referrer policy.
- Rate limits for sign-in, sign-up, password reset and change, invitations, uploads, SSO and the API are stored in PostgreSQL and shared across instances.
- Webhooks are HMAC-SHA256 signed and, in production, refuse non-https URLs and hosts that resolve to non-public addresses (including IPv6 forms that embed a private IPv4 address). The host is resolved once and the connection is pinned to the checked address, so DNS rebinding cannot redirect a delivery; TLS still verifies the hostname. Redirect responses are not followed.
- OIDC sign-in links to an existing account only if it has no external identity yet. If that account's email was never verified, linking removes its password and ends its sessions, so whoever pre-registered the address loses access.

## Known limitations

- IP-based rate limits trust `X-Forwarded-For`. Run the app behind a proxy that sets it.
- ClamAV is signature based. A clean verdict is evidence, not proof; the pipeline also re-encodes images and never serves originals. PDF checks inspect raw bytes and do not decompress object streams.
- `WEBHOOK_ALLOW_INSECURE=true` skips the private-address check entirely. Production refuses it.
- ClamAV's default stream limit (`StreamMaxLength`, 25 MB) is below the default video upload limit (`MAX_VIDEO_UPLOAD_BYTES`, 200 MiB). Larger videos fail processing until you raise the clamd limit.
- An API key's `last_used_at` is updated when the key authenticates, before scope checks, so a request refused for a missing scope still counts as use.
- The console email adapter prints links to the server log. Configure SMTP before inviting real users (production refuses console email).
- The app does not send `Strict-Transport-Security`; add it at the TLS proxy.
