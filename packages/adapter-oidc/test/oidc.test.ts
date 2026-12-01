import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { createAuthRequest, OidcClient, OidcError } from "../src/index.ts";

/** A minimal OpenID provider: discovery, JWKS and a token endpoint that checks PKCE and issues signed ID tokens. */
describe("OidcClient against a local provider", () => {
  let server: Server;
  let issuer = "";
  let keys: Awaited<ReturnType<typeof generateKeyPair>>;
  let otherKeys: Awaited<ReturnType<typeof generateKeyPair>>;
  const codes = new Map<string, { challenge: string; nonce: string; claims: Record<string, unknown>; badKey?: boolean; audience?: string }>();

  before(async () => {
    keys = await generateKeyPair("RS256");
    otherKeys = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
    server = createServer(async (req, res) => {
      const url = new URL(req.url!, issuer);
      if (url.pathname === "/.well-known/openid-configuration") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` }));
      } else if (url.pathname === "/jwks") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ keys: [jwk] }));
      } else if (url.pathname === "/token" && req.method === "POST") {
        let body = "";
        for await (const c of req) body += c;
        const p = new URLSearchParams(body);
        const entry = codes.get(p.get("code") ?? "");
        const { createHash } = await import("node:crypto");
        const challenge = createHash("sha256")
          .update(p.get("code_verifier") ?? "")
          .digest("base64url");
        if (!entry || entry.challenge !== challenge || p.get("client_secret") !== "secret") {
          res.writeHead(400).end(JSON.stringify({ error: "invalid_grant" }));
          return;
        }
        const idToken = await new SignJWT({ nonce: entry.nonce, ...entry.claims })
          .setProtectedHeader({ alg: "RS256", kid: "k1" })
          .setIssuer(issuer)
          .setAudience(entry.audience ?? "client-1")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(entry.badKey ? otherKeys.privateKey : keys.privateKey);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ id_token: idToken, token_type: "Bearer" }));
      } else res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    issuer = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  after(() => new Promise<void>((r) => server.close(() => r())));

  const client = () => new OidcClient({ issuer, clientId: "client-1", clientSecret: "secret", redirectUri: "http://localhost:3000/auth/oidc/callback" });

  it("builds an authorization URL with PKCE, state and nonce", async () => {
    const req = createAuthRequest();
    const u = new URL(await client().authorizationUrl(req));
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.equal(u.searchParams.get("code_challenge"), req.codeChallenge);
    assert.equal(u.searchParams.get("state"), req.state);
    assert.equal(u.searchParams.get("nonce"), req.nonce);
    assert.equal(u.searchParams.get("scope"), "openid email profile");
  });

  it("completes a sign-in and returns the verified identity", async () => {
    const req = createAuthRequest();
    codes.set("good", {
      challenge: req.codeChallenge,
      nonce: req.nonce,
      claims: { sub: "user-1", email: "ada@example.com", email_verified: true, name: "Ada" },
    });
    const id = await client().complete({ code: "good", codeVerifier: req.codeVerifier, nonce: req.nonce });
    assert.deepEqual(id, { subject: "user-1", email: "ada@example.com", emailVerified: true, name: "Ada" });
  });

  it("rejects a wrong PKCE verifier, a replayed nonce, a forged signature and a token for another client", async () => {
    const req = createAuthRequest();
    codes.set("c1", { challenge: req.codeChallenge, nonce: req.nonce, claims: { sub: "u", email: "a@example.com", email_verified: true } });
    await assert.rejects(client().complete({ code: "c1", codeVerifier: "wrong", nonce: req.nonce }), OidcError);
    await assert.rejects(client().complete({ code: "c1", codeVerifier: req.codeVerifier, nonce: "other-nonce" }), /does not belong/);
    codes.set("forged", { challenge: req.codeChallenge, nonce: req.nonce, claims: { sub: "u", email: "a@example.com", email_verified: true }, badKey: true });
    await assert.rejects(client().complete({ code: "forged", codeVerifier: req.codeVerifier, nonce: req.nonce }), /not valid/);
    codes.set("aud", {
      challenge: req.codeChallenge,
      nonce: req.nonce,
      claims: { sub: "u", email: "a@example.com", email_verified: true },
      audience: "someone-else",
    });
    await assert.rejects(client().complete({ code: "aud", codeVerifier: req.codeVerifier, nonce: req.nonce }), /not valid/);
  });

  it("reports unverified emails and refuses non-https issuers in production setups", async () => {
    const req = createAuthRequest();
    codes.set("unverified", { challenge: req.codeChallenge, nonce: req.nonce, claims: { sub: "u2", email: "b@example.com", email_verified: false } });
    const id = await client().complete({ code: "unverified", codeVerifier: req.codeVerifier, nonce: req.nonce });
    assert.equal(id.emailVerified, false);
    assert.throws(
      () => new OidcClient({ issuer: "http://idp.example.com", clientId: "c", clientSecret: "s", redirectUri: "https://cms.example.com/cb" }),
      /https/,
    );
  });
});
