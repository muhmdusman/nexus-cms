import { NextResponse, type NextRequest } from "next/server";
import { createAuthRequest } from "@nexus-cms/adapter-oidc";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { clientIp, safeNextPath } from "@/server/session";
import { OIDC_COOKIE, OIDC_COOKIE_PATH, OIDC_STATE_TTL_SECONDS, sealOidcAttempt, type OidcErrorCode } from "../state";

export const dynamic = "force-dynamic";

/**
 * Starts an OpenID Connect sign-in: creates state, nonce and a PKCE verifier, keeps them in a sealed, httpOnly,
 * short-lived cookie scoped to /auth/oidc, and redirects to the provider. Only available when OIDC is configured.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const c = container();
  const appUrl = c.config.NEXUS_APP_URL;
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const fail = (code: OidcErrorCode) => {
    const u = new URL("/sign-in", appUrl);
    u.searchParams.set("error", code);
    if (next !== "/dashboard") u.searchParams.set("next", next);
    return NextResponse.redirect(u, 303);
  };
  if (!c.oidc) return fail("oidc_unavailable");
  if (!(await allow(`oidc:start:${await clientIp()}`, 30, 60))) return fail("oidc_rate");

  const attempt = createAuthRequest();
  let target: string;
  try {
    target = await c.oidc.client.authorizationUrl(attempt);
  } catch (e) {
    console.error("oidc: could not build the authorization URL", e instanceof Error ? e.message : e);
    return fail("oidc_failed");
  }
  const res = NextResponse.redirect(target, 302);
  res.cookies.set(OIDC_COOKIE, sealOidcAttempt(c.secrets, { state: attempt.state, nonce: attempt.nonce, codeVerifier: attempt.codeVerifier, next }), {
    httpOnly: true,
    secure: appUrl.startsWith("https://"),
    sameSite: "lax", // the provider's redirect back is a top-level GET navigation
    path: OIDC_COOKIE_PATH,
    maxAge: OIDC_STATE_TTL_SECONDS,
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
