# @nexus-cms/adapter-oidc

OpenID Connect sign-in with the authorization code flow, PKCE (S256), `state` and `nonce`. Uses `jose` for JWKS and ID token verification.

```ts
import { OidcClient, createAuthRequest } from "@nexus-cms/adapter-oidc";

const client = new OidcClient({
  issuer: "https://accounts.google.com",
  clientId: "...",
  clientSecret: "...",
  redirectUri: "https://cms.example.com/auth/oidc/callback",
  // scopes: ["openid", "email", "profile"] (default)
});

// Start: keep state, nonce and codeVerifier server-side (NEXUS seals them into a short-lived cookie).
const req = createAuthRequest();
const url = await client.authorizationUrl({
  state: req.state,
  nonce: req.nonce,
  codeChallenge: req.codeChallenge,
});

// Callback: after checking `state`
const identity = await client.complete({
  code,
  codeVerifier: req.codeVerifier,
  nonce: req.nonce,
});
// { subject, email, emailVerified, name }
```

- `issuer` and `redirectUri` must use `https://` unless the host is `localhost` or `127.0.0.1`.
- Discovery is read from `<issuer>/.well-known/openid-configuration` (10 s timeout); its `issuer` must match the configured one.
- The ID token is verified for issuer, audience (client id) and nonce, with 30 s clock tolerance. Failures throw `OidcError`.

In NEXUS the client is created by `@nexus-cms/runtime` when `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` are set; the routes are `apps/web/src/app/auth/oidc/start` and `.../callback`. See [Authentication](../../docs/authentication.md#single-sign-on-oidc).

## Tests

`pnpm --filter @nexus-cms/adapter-oidc test` runs against a stub provider on a local HTTP server; no network needed.
