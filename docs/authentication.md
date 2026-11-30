# Authentication and authorization

NEXUS has built-in email and password accounts with database sessions, optional OpenID Connect sign-in, organization and site roles enforced by PostgreSQL, and site-scoped API keys for the HTTP API.

The code is in `packages/core/src/adapters/local-auth.ts` (`LocalAuthProvider`), `packages/adapter-postgres/src/pg-auth-store.ts`, `packages/adapter-oidc`, `apps/web/src/actions/auth.ts`, `apps/web/src/server/session.ts` and `packages/content/src/members.ts`.

## Accounts

### Sign-up and passwords

- Sign up at `/sign-up`. Passwords must be 12 to 256 characters ("Use at least 12 characters").
- Email addresses are trimmed and lowercased.
- Passwords are hashed with scrypt (N = 2^15, r = 8, p = 1, 16-byte random salt, 32-byte key) and stored as `scrypt$N$r$p$<salt>$<key>`.
- Sign-in with an unknown email still runs a dummy hash check so the response time does not reveal whether an account exists. The error is "Invalid email or password".
- Sign-up does reveal existing accounts: "An account with this email already exists".

### Sessions

- A session token is 32 random bytes (base64url). Only its SHA-256 hash is stored in `auth_sessions`, with the user agent (up to 300 characters).
- The cookie is `nexus_session`: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `NEXUS_APP_URL` uses `https://`, and an `Expires` date.
- Sessions last 14 days. They are not extended on use. `last_seen_at` is updated at most every 5 minutes.
- **Profile** (`/dashboard/profile`) lists your active sessions (device, created, last active, expires) and has **Sign out other sessions**.
- Signing out deletes the session row and the cookie.

### Email verification

- Every sign-up sends "Verify your email" with a link to `/auth/verify-email?token=...`. The token is valid for 24 hours and single-use.
- The page does not consume the token on load. You must press **Confirm email address**, so link scanners in mail systems cannot use it up.
- With `AUTH_REQUIRE_EMAIL_VERIFICATION=true` (the default, and required in production), sign-in is refused until the address is verified. When the password is correct but the email is unverified, the sign-in form sends a new verification link automatically (at most 3 per hour per address) and shows "Verify your email before signing in. We sent a new verification link; check your inbox." A wrong password gives "Invalid email or password" and sends nothing.
- With `false` (the `.env.example` value), sign-up signs you in immediately. The email is still sent.
- Accepting an invitation and signing in through OIDC with a verified email also mark the address verified.
- There is no separate "resend" button; signing in again with the correct password is how a user gets a new link. `LocalAuthProvider.resendVerification(email)` (on the `AuthProvider` port) sends it; it does nothing for unknown or already verified addresses. See [Troubleshooting](troubleshooting.md#sign-in-and-email).

### Password reset

1. `/forgot-password` sends "Reset your password" with a link to `/auth/reset-password?token=...`. The page always answers "If an account exists for that address, a reset link has been sent."
2. The token is valid for 1 hour and works once.
3. Setting a new password ends every session of that user. You then sign in again.

### Changing your password

On the profile page. You need the current password, unless the account has no password (it was created through SSO, or its password was removed when SSO was linked). Changing the password signs out your other sessions and keeps the current one.

## Single sign-on (OIDC)

NEXUS supports one OpenID Connect provider at a time (Google, Microsoft Entra ID, Keycloak, Authentik and others). It uses the authorization code flow with PKCE (S256), `state` and `nonce`.

### Setup

1. Register an application (web client) with your provider.
2. Set the redirect URI to `${NEXUS_APP_URL}/auth/oidc/callback`, for example `https://cms.example.com/auth/oidc/callback`.
3. Set in the environment:

   ```
   OIDC_ISSUER=https://accounts.google.com
   OIDC_CLIENT_ID=...
   OIDC_CLIENT_SECRET=...
   OIDC_DISPLAY_NAME=Google
   ```

4. Restart the web app. The sign-in and sign-up pages show **Continue with Google** (or "Continue with single sign-on" by default).

Requirements and behavior:

- The issuer and redirect URI must use `https://`, except for `localhost` and `127.0.0.1`.
- The app reads `${OIDC_ISSUER}/.well-known/openid-configuration` (10 s timeout). The `issuer` in that document must match `OIDC_ISSUER`, ignoring a trailing slash.
- Scopes: `openid email profile`.
- The ID token is verified against the provider's JWKS (issuer, audience = client id, 30 s clock tolerance, nonce).
- The provider must return `email_verified: true`. Otherwise sign-in fails with "Your identity provider has not verified your email address."
- The flow state is kept in a sealed, `HttpOnly` cookie `nexus_oidc` (path `/auth/oidc`, 10 minutes), encrypted with `NEXUS_SECRETS_KEY`.

Account linking:

1. A known (provider, subject) pair signs in to its account.
2. Otherwise, an existing account with the same email is linked, but only if it has no external identity yet. An account already linked to another identity is not linked again; sign-in fails with `oidc_conflict`.
3. Otherwise, a new account without a password is created.

If the account linked in step 2 had never verified its email, linking marks the email verified, removes the account's password (password sign-in then fails) and ends all of its sessions. Whoever registered the address first may not own it, so this prevents a pre-registered account from keeping access after the real owner signs in with SSO. The owner can set a new password later on the profile page or through password reset. An account whose email was already verified keeps its password and sessions.

Errors redirect to `/sign-in?error=<code>` with the title "Single sign-on did not complete":

| Code               | Message                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `oidc_unavailable` | Single sign-on is not configured on this server.                                               |
| `oidc_state`       | The sign-in attempt expired or was started in another browser. Try again.                      |
| `oidc_denied`      | Sign-in was cancelled at the identity provider.                                                |
| `oidc_failed`      | Single sign-on failed. Try again, or sign in with your email and password.                     |
| `oidc_unverified`  | Your identity provider has not verified your email address.                                    |
| `oidc_conflict`    | An account with this email already exists and could not be linked. Sign in with your password. |
| `oidc_rate`        | Too many sign-in attempts. Wait a minute and try again.                                        |

## Rate limits

Limits use fixed windows. With `RATE_LIMIT_DRIVER=postgres` (the default) they are shared by all web instances. The client IP is the first `X-Forwarded-For` entry, then `X-Real-IP`. Run the app behind a proxy that sets these headers; otherwise clients can spoof them.

| Action                       | Limit                                   | Message                                           |
| ---------------------------- | --------------------------------------- | ------------------------------------------------- |
| Sign-in                      | 8 per email and 32 per IP per minute    | Too many attempts. Wait a minute and try again.   |
| Sign-up                      | 5 per email and 20 per IP per minute    | Too many attempts. Wait a minute and try again.   |
| Password reset request       | 3 per email and 12 per IP per minute    | (the usual neutral message)                       |
| Password change              | 5 per user and 20 per IP per 15 minutes | Too many attempts. Wait 15 minutes and try again. |
| Invitations                  | 20 per user per hour                    | You have sent many invitations. Try again later.  |
| OIDC start and callback      | 30 per IP per minute each               | `oidc_rate`                                       |
| Upload sessions              | 60 per user per minute                  | HTTP 429 "Too many uploads. Wait a minute."       |
| API key and webhook creation | 20 per user per hour each               |                                                   |
| HTTP API                     | see [API](api.md#rate-limits)           |                                                   |

Email verification, the reset form submission and invitation acceptance are not rate limited. Their tokens are 256-bit random values.

## Request forgery protection

- Dashboard changes use Next.js server actions. Next.js checks that the `Origin` of a server action matches the host. Cookies are `SameSite=Lax`.
- The JSON upload endpoints (`POST /api/uploads`, `POST /api/uploads/{id}/complete`) require an `Origin` header equal to the origin of `NEXUS_APP_URL`, otherwise 403 `{"error":"cross-origin request refused"}`.
- The Content-Security-Policy sets `form-action 'self'` and `frame-ancestors 'none'` (see [Architecture](architecture.md#security-model)).
- After sign-in, `next` parameters are accepted only as same-site relative paths; anything else goes to `/dashboard`.

## Organizations, roles and site roles

- Creating an organization makes you its `ORGANIZATION_ADMIN`.
- Each member has one organization role: `ORGANIZATION_ADMIN`, `SITE_ADMIN`, `EDITOR`, `AUTHOR`, `CONTRIBUTOR` or `VIEWER`. The full permission matrix is in [Database](database.md#roles-and-permissions).
- A member can also have a **site role** (`SITE_ADMIN`, `EDITOR`, `AUTHOR`, `CONTRIBUTOR` or `VIEWER`) on individual websites. A site role adds permissions on that site; it never removes what the organization role allows. Typical use: invite someone as `VIEWER` and make them `EDITOR` on one website.
- Assign site roles at **Website → Members** (`/dashboard/sites/<id>/members`). Only users with `org.members.manage` (organization admins) can change them.

The database enforces the rules, whatever the UI does:

- You cannot grant a role ranked above your own, and nobody can grant `SUPER_ADMIN`.
- You cannot change or remove a member who outranks you. You can always leave.
- An organization always keeps at least one `ORGANIZATION_ADMIN`: "An organization must keep at least one organization admin".

## Invitations

1. An organization admin opens **Members** (`/dashboard/orgs/<id>/members`), enters an email and a role, and sends the invitation.
2. NEXUS emails "You have been invited to <organization> on NEXUS CMS" with a link to `/invite/accept?token=...`. The link works once and expires after 7 days. Sending a new invitation to the same address revokes the older one.
3. The invitee signs in or creates an account with the invited address, then presses **Accept invitation**.
4. Accepting checks that the signed-in account's email equals the invited address. Otherwise: "This invitation is invalid, expired, or was sent to a different email address".

Pending invitations are listed on the members page and can be revoked. The database also supports invitations scoped to a single site, but the UI does not create them.

## API keys

API keys authenticate the management endpoints of the HTTP API. They are created at **Website → Developers** by organization admins (the `apikeys.manage` permission).

- Format: `nxk_<8-character prefix>_<43-character secret>`. The key is shown once. Only its SHA-256 hash and the prefix are stored.
- Each key belongs to one website and has one or more scopes: `content:read`, `content:write`, `content:publish`, `media:read`. Scopes are independent: `content:write` does not include `content:read`.
- Expiry: never, or 1 to 3650 days (the UI offers 30, 90 and 365 days).
- A key acts as the user who created it. Requests run with that user's database permissions, limited to the key's website and scopes. If the creator loses a permission, the key loses it too. If the creator leaves the organization, the key stops working.
- Revoking a key takes effect on the next request. `last_used_at` is shown in the key list.

See [API](api.md#authentication) for how to send a key.
