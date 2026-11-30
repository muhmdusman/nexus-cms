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
- Webhooks are HMAC-SHA256 signed and, in production, refuse non-https URLs and hosts that resolve to private addresses.

## Known limitations

- IP-based rate limits trust `X-Forwarded-For`. Run the app behind a proxy that sets it.
- ClamAV is signature based. A clean verdict is evidence, not proof; the pipeline also re-encodes images and never serves originals. PDF checks inspect raw bytes and do not decompress object streams.
- OIDC sign-in links to an existing account with the same email even if that account never verified its email. Avoid enabling SSO together with open sign-up until this is fixed.
- The webhook private-address check resolves DNS before the request, so DNS rebinding between check and connection is not prevented.
- The console email adapter prints links to the server log. Configure SMTP before inviting real users (production refuses console email).
- The app does not send `Strict-Transport-Security`; add it at the TLS proxy.
