# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub's "Report a vulnerability" (Security tab of the repository) instead of a public issue. Include the affected version or commit, steps to reproduce, and the impact you see. We aim to acknowledge reports within a few days.

## Design summary

- Tenant isolation is enforced in PostgreSQL (Row Level Security, composite foreign keys), not only in application code. SQL tests in `database/tests` run in CI.
- Anonymous visitors can read only immutable published snapshots, through functions. They have no table access to drafts.
- Uploads go to a private quarantine area, are identified by content, size- and pixel-limited, scanned, and re-encoded. Only `processed/` non-original variants are ever publicly deliverable. Originals stay private.
- The editor document is validated against an allow-list on save and on read, and rendered through React with no stored HTML.
- Production configuration refuses example secrets, a disabled scanner, plain HTTP and unverified email.
- Sessions use random tokens stored as hashes, in `HttpOnly`, `SameSite=Lax` cookies. State-changing JSON endpoints check the request origin.

## Known limitations

- Rate limiting is in-process. Run a shared cache adapter before scaling to several web instances.
- A strict Content-Security-Policy with nonces is not yet in place; basic hardening headers are.
- ClamAV is signature based. A clean verdict is evidence, not proof; the pipeline also re-encodes images and never serves originals.
- The local email adapter prints links to the server log. Configure a real mail adapter before enabling verification for real users.
