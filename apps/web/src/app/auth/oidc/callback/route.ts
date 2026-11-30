import { NextResponse, type NextRequest } from "next/server";
import { getProfile, updateProfile } from "@nexus-cms/content";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { clientIp, safeNextPath, setSessionCookie } from "@/server/session";
import { OIDC_COOKIE, OIDC_COOKIE_PATH, openOidcAttempt, stateMatches, type OidcErrorCode } from "../state";

export const dynamic = "force-dynamic";

/**
 * Provider redirect target: checks state against the sealed cookie, exchanges the code (PKCE), verifies the ID token
 * (signature, issuer, audience, expiry, nonce), then signs the person in. Errors go to /sign-in?error=<code>.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const c = container();
  const appUrl = c.config.NEXUS_APP_URL;
  const params = request.nextUrl.searchParams;
  const attempt = openOidcAttempt(c.secrets, request.cookies.get(OIDC_COOKIE)?.value);
  const next = safeNextPath(attempt?.next);

  const done = (res: NextResponse) => {
    // The attempt is single use, whatever the outcome.
    res.cookies.set(OIDC_COOKIE, "", { httpOnly: true, secure: appUrl.startsWith("https://"), sameSite: "lax", path: OIDC_COOKIE_PATH, maxAge: 0 });
    res.headers.set("Cache-Control", "no-store");
    return res;
  };
  const fail = (code: OidcErrorCode) => {
    const u = new URL("/sign-in", appUrl);
    u.searchParams.set("error", code);
    if (next !== "/dashboard") u.searchParams.set("next", next);
    return done(NextResponse.redirect(u, 303));
  };

  if (!c.oidc) return fail("oidc_unavailable");
  if (!(await allow(`oidc:callback:${await clientIp()}`, 30, 60))) return fail("oidc_rate");
  if (params.get("error")) return fail(params.get("error") === "access_denied" ? "oidc_denied" : "oidc_failed");
  if (!attempt || !stateMatches(attempt.state, params.get("state"))) return fail("oidc_state");
  const code = params.get("code");
  if (!code || code.length > 2048) return fail("oidc_failed");

  let identity;
  try {
    identity = await c.oidc.client.complete({ code, codeVerifier: attempt.codeVerifier, nonce: attempt.nonce });
  } catch (e) {
    console.error("oidc: sign-in failed", e instanceof Error ? e.message : e);
    return fail("oidc_failed");
  }

  const r = await c.auth.signInExternal({
    provider: "oidc",
    subject: identity.subject,
    email: identity.email,
    emailVerified: identity.emailVerified,
    userAgent: request.headers.get("user-agent"),
  });
  if (!r.ok) return fail(r.error.code === "email_not_verified" ? "oidc_unverified" : r.error.code === "email_taken" ? "oidc_conflict" : "oidc_failed");

  await setSessionCookie(r.value.token, r.value.session.expiresAt);

  // Best effort: adopt the provider's name when the profile still has the default display name (none, or the
  // email's local part that new accounts get from the database). A name the user chose is never replaced.
  if (identity.name) {
    const userId = r.value.session.user.id;
    const p = await getProfile(c.db, userId).catch(() => null);
    const defaultName = p?.ok ? p.value.email.split("@")[0] : undefined;
    if (p?.ok && (!p.value.displayName || p.value.displayName === defaultName)) {
      await updateProfile(c.db, userId, { displayName: identity.name.slice(0, 80) }).catch(() => undefined);
    }
  }
  return done(NextResponse.redirect(new URL(next, appUrl), 303));
}
