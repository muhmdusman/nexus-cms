import type { Result } from "../result.ts";

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthSession {
  user: AuthUser;
  expiresAt: Date;
}

export type AuthErrorCode =
  | "invalid_input"
  | "email_taken"
  | "invalid_credentials"
  | "email_not_verified"
  | "invalid_token";

/**
 * Authentication port. Implementations: local (password + DB sessions), Supabase Auth, OIDC (optional).
 * Session tokens are opaque to callers. Only the provider interprets them.
 */
export interface AuthProvider {
  signUp(input: { email: string; password: string }): Promise<Result<AuthUser, AuthErrorCode>>;
  signIn(input: { email: string; password: string }): Promise<Result<{ token: string; session: AuthSession }, AuthErrorCode>>;
  getSession(token: string): Promise<AuthSession | null>;
  signOut(token: string): Promise<void>;
  verifyEmail(token: string): Promise<Result<AuthUser, AuthErrorCode>>;
  /** Always resolves, whether or not the email exists, to avoid account enumeration. */
  /** Sends a new verification link to an unverified account; resolves the same way for unknown emails. */
  resendVerification(email: string): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  resetPassword(input: { token: string; newPassword: string }): Promise<Result<AuthUser, AuthErrorCode>>;
}
