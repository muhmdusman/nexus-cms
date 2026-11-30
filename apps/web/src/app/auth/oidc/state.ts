import { timingSafeEqual } from "node:crypto";

/**
 * The OIDC sign-in attempt (state, nonce, PKCE verifier, return path) is kept in a short-lived cookie between
 * /auth/oidc/start and /auth/oidc/callback. It is sealed with authenticated encryption (SecretBox, AES-256-GCM),
 * so the browser can neither read the verifier nor forge or alter the values. Pure functions: tested with node --test.
 */

export const OIDC_COOKIE = "nexus_oidc";
export const OIDC_COOKIE_PATH = "/auth/oidc";
export const OIDC_STATE_TTL_SECONDS = 600;

export interface Sealer {
  seal(plaintext: string): string;
  open(sealed: string): string;
}

export interface OidcAttempt {
  state: string;
  nonce: string;
  codeVerifier: string;
  next: string;
}

interface Stored extends OidcAttempt {
  v: 1;
  /** Expiry, milliseconds since the epoch. */
  exp: number;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

export function sealOidcAttempt(box: Sealer, attempt: OidcAttempt, now: number = Date.now()): string {
  const stored: Stored = { v: 1, ...attempt, exp: now + OIDC_STATE_TTL_SECONDS * 1000 };
  return box.seal(JSON.stringify(stored));
}

/** Returns the attempt, or null when the cookie is missing, tampered with, malformed or expired. */
export function openOidcAttempt(box: Sealer, sealed: string | undefined | null, now: number = Date.now()): OidcAttempt | null {
  if (!sealed || sealed.length > 4096) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(box.open(sealed));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<Stored>;
  if (s.v !== 1 || typeof s.exp !== "number" || s.exp <= now) return null;
  if (typeof s.state !== "string" || typeof s.nonce !== "string" || typeof s.codeVerifier !== "string" || typeof s.next !== "string") return null;
  if (!TOKEN_RE.test(s.state) || !TOKEN_RE.test(s.nonce) || !TOKEN_RE.test(s.codeVerifier) || s.next.length > 2000) return null;
  return { state: s.state, nonce: s.nonce, codeVerifier: s.codeVerifier, next: s.next };
}

/** Constant-time comparison of the returned `state` with the stored one. */
export function stateMatches(expected: string, received: string | null): boolean {
  if (received === null) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Error codes the sign-in page knows how to explain (never reflect provider text into the URL). */
export const OIDC_ERRORS = {
  oidc_unavailable: "Single sign-on is not configured on this server.",
  oidc_state: "The sign-in attempt expired or was started in another browser. Try again.",
  oidc_denied: "Sign-in was cancelled at the identity provider.",
  oidc_failed: "Single sign-on failed. Try again, or sign in with your email and password.",
  oidc_unverified: "Your identity provider has not verified your email address.",
  oidc_conflict: "An account with this email already exists and could not be linked. Sign in with your password.",
  oidc_rate: "Too many sign-in attempts. Wait a minute and try again.",
} as const;

export type OidcErrorCode = keyof typeof OIDC_ERRORS;

export const oidcErrorMessage = (code: unknown): string | null => (typeof code === "string" && code in OIDC_ERRORS ? OIDC_ERRORS[code as OidcErrorCode] : null);
