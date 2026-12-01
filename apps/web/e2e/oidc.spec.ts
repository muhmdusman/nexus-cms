import { createHash, createPrivateKey, createPublicKey, createSign, generateKeyPairSync, randomBytes, type KeyObject } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createOrgAndSite, mailAvailable, newPage, PASSWORD, signUp, trackPageErrors, uniqueId, waitForMail } from "./helpers/app";

/**
 * Single sign-on against a local OpenID Connect provider stub. The app must run with
 * OIDC_ISSUER=http://127.0.0.1:9417 OIDC_CLIENT_ID=nexus-e2e OIDC_CLIENT_SECRET=e2e-secret OIDC_DISPLAY_NAME="Test SSO"
 * (see the CI e2e job). The app loads the discovery document lazily at the first sign-in, so the stub only has to be up
 * while these tests run.
 */

const PORT = 9417;
const ISSUER = `http://127.0.0.1:${PORT}`;
const CLIENT_ID = "nexus-e2e";
const CLIENT_SECRET = "e2e-secret";
const unique = uniqueId();

// The app caches the provider's keys, so a retry in a fresh worker must sign with the same key: keep it in a file.
const keyFile = join(tmpdir(), "nexus-e2e-oidc-key.pem");
function signingKey(): KeyObject {
  if (existsSync(keyFile)) return createPrivateKey(readFileSync(keyFile, "utf8"));
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  return privateKey;
}
const privateKey = signingKey();
const KID = createHash("sha256")
  .update(privateKey.export({ type: "pkcs8", format: "pem" }))
  .digest("base64url")
  .slice(0, 16);
const publicJwk = createPublicKey(privateKey).export({ format: "jwk" });

interface Identity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  /** Redirect back with a different state than the app sent. */
  tamperState?: boolean;
}

/** What /authorize hands out next; each test sets it before clicking "Continue with Test SSO". */
let identity: Identity | null = null;
const codes = new Map<string, { identity: Identity; nonce: string; challenge: string; redirectUri: string }>();
/** Requests the stub saw, for assertions. */
const seen: string[] = [];

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
function idToken(claims: Record<string, unknown>): string {
  const input = `${b64({ alg: "RS256", typ: "JWT", kid: KID })}.${b64(claims)}`;
  return `${input}.${createSign("RSA-SHA256").update(input).sign(privateKey).toString("base64url")}`;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

let server: Server;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", ISSUER);
      seen.push(url.pathname);
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/.well-known/openid-configuration") {
        return json(200, {
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          jwks_uri: `${ISSUER}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["client_secret_post"],
        });
      }
      if (url.pathname === "/jwks") return json(200, { keys: [{ ...publicJwk, kid: KID, alg: "RS256", use: "sig" }] });
      if (url.pathname === "/authorize") {
        const p = url.searchParams;
        const redirectUri = p.get("redirect_uri") ?? "";
        if (p.get("client_id") !== CLIENT_ID || p.get("response_type") !== "code" || p.get("code_challenge_method") !== "S256" || !p.get("nonce"))
          return json(400, { error: "invalid_request" });
        if (!identity) return json(500, { error: "the test did not choose an identity" });
        const code = randomBytes(16).toString("base64url");
        codes.set(code, { identity, nonce: p.get("nonce")!, challenge: p.get("code_challenge") ?? "", redirectUri });
        const back = new URL(redirectUri);
        back.searchParams.set("code", code);
        back.searchParams.set("state", identity.tamperState ? `${p.get("state")}x` : (p.get("state") ?? ""));
        res.writeHead(302, { location: back.toString() });
        return res.end();
      }
      if (url.pathname === "/token" && req.method === "POST") {
        const form = new URLSearchParams(await readBody(req));
        const grant = codes.get(form.get("code") ?? "");
        codes.delete(form.get("code") ?? "");
        if (form.get("client_id") !== CLIENT_ID || form.get("client_secret") !== CLIENT_SECRET) return json(401, { error: "invalid_client" });
        if (!grant || form.get("grant_type") !== "authorization_code" || form.get("redirect_uri") !== grant.redirectUri)
          return json(400, { error: "invalid_grant" });
        const verifier = form.get("code_verifier") ?? "";
        if (createHash("sha256").update(verifier).digest("base64url") !== grant.challenge)
          return json(400, { error: "invalid_grant", error_description: "PKCE" });
        const now = Math.floor(Date.now() / 1000);
        const { sub, email, emailVerified, name } = grant.identity;
        const token = idToken({
          iss: ISSUER,
          aud: CLIENT_ID,
          sub,
          email,
          email_verified: emailVerified,
          ...(name ? { name } : {}),
          nonce: grant.nonce,
          iat: now,
          exp: now + 300,
        });
        return json(200, { access_token: randomBytes(16).toString("base64url"), token_type: "Bearer", expires_in: 300, id_token: token });
      }
      json(404, { error: "not_found" });
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", resolve);
  });
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Starts single sign-on from the sign-in page with `who` as the identity the provider returns. */
async function continueWithSso(page: Page, who: Identity): Promise<void> {
  identity = who;
  await page.goto("/sign-in");
  const button = page.getByTestId("oidc-sign-in");
  await expect(button).toHaveText("Continue with Test SSO");
  await button.click();
}

async function expectSignedInAs(page: Page, email: string): Promise<void> {
  await page.goto("/dashboard/profile");
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
}

async function passwordSignIn(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("a new person signs in with single sign-on", async ({ browser }) => {
  const page = await newPage(browser);
  const pageErrors = trackPageErrors(page);
  const email = `sso-new-${unique}@example.com`;
  await continueWithSso(page, { sub: `sub-new-${unique}`, email, emailVerified: true, name: "Sso Newcomer" });
  await page.waitForURL("**/dashboard");
  await expect(page.getByLabel("Organization name")).toBeVisible();
  await expectSignedInAs(page, email);
  // The provider's name replaces the default display name (the email's local part set by the database).
  await expect(page.getByTestId("display-name")).toHaveValue("Sso Newcomer");
  expect(seen).toContain("/.well-known/openid-configuration");
  expect(seen).toContain("/token");
  // The same identity signs in to the same account again.
  const again = await newPage(browser);
  await continueWithSso(again, { sub: `sub-new-${unique}`, email, emailVerified: true });
  await again.waitForURL("**/dashboard");
  await expectSignedInAs(again, email);
  expect(pageErrors).toEqual([]);
});

test("single sign-on links to an existing verified account with the same email", async ({ browser }) => {
  test.skip(!mailAvailable, "needs the SMTP inbox (MAILPIT_API_URL) to verify the email address");
  const email = `sso-linked-${unique}@example.com`;
  const owner = await newPage(browser);
  const pageErrors = trackPageErrors(owner);
  await signUp(owner, email);
  const orgName = `Linked Org ${unique}`;
  await createOrgAndSite(owner, orgName, "Linked Site");
  const mail = await waitForMail(email, "Verify your email");
  await owner.goto(mail.link);
  await owner.getByRole("button", { name: "Confirm email address" }).click();
  await owner.waitForURL("**/dashboard");

  const sso = await newPage(browser);
  await continueWithSso(sso, { sub: `sub-linked-${unique}`, email, emailVerified: true });
  await sso.waitForURL("**/dashboard");
  // Same user: the organization created with the password account is there.
  await expect(sso.getByText(orgName)).toBeVisible();
  await expectSignedInAs(sso, email);

  // A verified account keeps its password and its sessions.
  await owner.goto("/dashboard");
  await expect(owner.getByText(orgName)).toBeVisible();
  const pw = await newPage(browser);
  await passwordSignIn(pw, email);
  await pw.waitForURL("**/dashboard");
  expect(pageErrors).toEqual([]);
});

test("single sign-on takes over an unverified pre-registered account and revokes its password", async ({ browser }) => {
  const email = `sso-squat-${unique}@example.com`;
  // Someone registers the address with a password; email verification is not required, so they are signed in.
  const squatter = await newPage(browser);
  const pageErrors = trackPageErrors(squatter);
  await signUp(squatter, email);
  await expectSignedInAs(squatter, email);
  await expect(squatter.getByText("(email not verified)")).toBeVisible();

  const owner = await newPage(browser);
  await continueWithSso(owner, { sub: `sub-squat-${unique}`, email, emailVerified: true });
  await owner.waitForURL("**/dashboard");
  await expectSignedInAs(owner, email);
  await expect(owner.getByText("(email not verified)")).toHaveCount(0);

  // The earlier password session is gone and the password no longer works.
  await squatter.goto("/dashboard");
  await expect(squatter).toHaveURL(/\/sign-in/);
  await passwordSignIn(squatter, email);
  await expect(squatter.locator("form [role=alert]")).toContainText("Invalid email or password");
  expect(pageErrors).toEqual([]);
});

test("an email address the provider has not verified is refused", async ({ browser }) => {
  const page = await newPage(browser);
  const pageErrors = trackPageErrors(page);
  await continueWithSso(page, { sub: `sub-unverified-${unique}`, email: `sso-unverified-${unique}@example.com`, emailVerified: false });
  await page.waitForURL("**/sign-in?error=oidc_unverified");
  await expect(page.getByText("Single sign-on did not complete")).toBeVisible();
  await expect(page.getByText("Your identity provider has not verified your email address.")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
  expect(pageErrors).toEqual([]);
});

test("a tampered state is refused without a session", async ({ browser }) => {
  const page = await newPage(browser);
  const pageErrors = trackPageErrors(page);
  const before = codes.size;
  await continueWithSso(page, { sub: `sub-tamper-${unique}`, email: `sso-tamper-${unique}@example.com`, emailVerified: true, tamperState: true });
  await page.waitForURL("**/sign-in?error=oidc_state");
  await expect(page.getByText("The sign-in attempt expired or was started in another browser. Try again.")).toBeVisible();
  // The code was never redeemed.
  expect(codes.size).toBe(before + 1);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
  expect((await page.context().cookies()).some((c) => c.name === "nexus_oidc")).toBe(false);
  expect(pageErrors).toEqual([]);
});
