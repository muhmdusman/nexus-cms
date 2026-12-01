import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/**
 * OpenID Connect sign-in (authorization code flow with PKCE and nonce). Works with Google, Microsoft Entra ID,
 * Keycloak, Authentik, Auth0 and any provider that publishes a discovery document.
 */
export interface OidcSettings {
  /** e.g. https://accounts.google.com */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Absolute callback URL registered at the provider, e.g. https://cms.example.com/auth/oidc/callback */
  redirectUri: string;
  scopes?: string[];
  fetch?: typeof fetch;
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

export interface OidcIdentity {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export class OidcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OidcError";
  }
}

const b64url = (b: Buffer) => b.toString("base64url");

/** Random values for one sign-in attempt. Keep them server-side (an encrypted cookie) until the callback. */
export function createAuthRequest(): { state: string; nonce: string; codeVerifier: string; codeChallenge: string } {
  const codeVerifier = b64url(randomBytes(32));
  return {
    state: b64url(randomBytes(24)),
    nonce: b64url(randomBytes(24)),
    codeVerifier,
    codeChallenge: b64url(createHash("sha256").update(codeVerifier).digest()),
  };
}

export class OidcClient {
  readonly #s: Required<Omit<OidcSettings, "fetch">> & { fetch: typeof fetch };
  #discovery: Discovery | null = null;
  #jwks: JWTVerifyGetKey | null = null;

  constructor(settings: OidcSettings) {
    this.#s = { scopes: ["openid", "email", "profile"], fetch: settings.fetch ?? fetch, ...settings } as Required<Omit<OidcSettings, "fetch">> & {
      fetch: typeof fetch;
    };
    for (const [k, v] of Object.entries({ issuer: settings.issuer, redirectUri: settings.redirectUri })) {
      const u = new URL(v);
      if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") throw new OidcError(`${k} must use https`);
    }
  }

  async #discover(): Promise<Discovery> {
    if (this.#discovery) return this.#discovery;
    const url = `${this.#s.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
    const res = await this.#s.fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new OidcError(`could not load the provider configuration (HTTP ${res.status})`);
    const d = (await res.json()) as Partial<Discovery>;
    if (!d.issuer || !d.authorization_endpoint || !d.token_endpoint || !d.jwks_uri) throw new OidcError("the provider configuration is incomplete");
    if (d.issuer.replace(/\/$/, "") !== this.#s.issuer.replace(/\/$/, "")) throw new OidcError("the provider configuration belongs to a different issuer");
    this.#discovery = d as Discovery;
    this.#jwks = createRemoteJWKSet(new URL(d.jwks_uri));
    return this.#discovery;
  }

  async authorizationUrl(request: { state: string; nonce: string; codeChallenge: string }): Promise<string> {
    const d = await this.#discover();
    const u = new URL(d.authorization_endpoint);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("client_id", this.#s.clientId);
    u.searchParams.set("redirect_uri", this.#s.redirectUri);
    u.searchParams.set("scope", this.#s.scopes.join(" "));
    u.searchParams.set("state", request.state);
    u.searchParams.set("nonce", request.nonce);
    u.searchParams.set("code_challenge", request.codeChallenge);
    u.searchParams.set("code_challenge_method", "S256");
    return u.toString();
  }

  /** Exchanges the code and verifies the ID token (signature, issuer, audience, expiry, nonce). */
  async complete(input: { code: string; codeVerifier: string; nonce: string }): Promise<OidcIdentity> {
    const d = await this.#discover();
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: this.#s.redirectUri,
      code_verifier: input.codeVerifier,
      client_id: this.#s.clientId,
      client_secret: this.#s.clientSecret,
    });
    const res = await this.#s.fetch(d.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new OidcError(`the provider refused the sign-in (HTTP ${res.status})`);
    const tokens = (await res.json()) as { id_token?: string };
    if (!tokens.id_token) throw new OidcError("the provider returned no ID token");
    let payload;
    try {
      ({ payload } = await jwtVerify(tokens.id_token, this.#jwks!, { issuer: d.issuer, audience: this.#s.clientId, clockTolerance: 30 }));
    } catch (e) {
      throw new OidcError(`the ID token is not valid: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (payload.nonce !== input.nonce) throw new OidcError("the ID token does not belong to this sign-in attempt");
    if (typeof payload.sub !== "string" || typeof payload.email !== "string") throw new OidcError("the provider did not share an email address");
    const verified = payload.email_verified === true || payload.email_verified === "true";
    return { subject: payload.sub, email: payload.email, emailVerified: verified, name: typeof payload.name === "string" ? payload.name : null };
  }
}
