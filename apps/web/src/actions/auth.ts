"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { clearSessionCookie, clientIp, getCurrentUser, safeNextPath, SESSION_COOKIE, setSessionCookie } from "@/server/session";
import { cookies, headers } from "next/headers";

/** `values` echoes non-secret fields back so React 19's automatic form reset does not erase what the user typed. */
export type FormState = { error?: string; message?: string; values?: Record<string, string> } | null;

const echoEmail = (form: FormData): Record<string, string> => ({ email: typeof form.get("email") === "string" ? (form.get("email") as string) : "" });

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));
const password = z.string().min(12, "Use at least 12 characters").max(256);

/** Stored with the session so the profile page can list devices. */
const userAgent = async (): Promise<string | null> => (await headers()).get("user-agent");

async function throttled(scope: string, who: string, limit: number): Promise<boolean> {
  const ip = await clientIp();
  return !((await allow(`${scope}:ip:${ip}`, limit * 4, 60)) && (await allow(`${scope}:id:${who}`, limit, 60)));
}

export async function signUpAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = z.object({ email, password }).safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again", values: echoEmail(form) };
  if (await throttled("signup", parsed.data.email, 5)) return { error: "Too many attempts. Wait a minute and try again.", values: echoEmail(form) };

  const c = container();
  const result = await c.auth.signUp(parsed.data);
  if (!result.ok) return { error: result.error.message, values: echoEmail(form) };

  if (!c.config.AUTH_REQUIRE_EMAIL_VERIFICATION) {
    const signedIn = await c.auth.signIn({ ...parsed.data, userAgent: await userAgent() });
    if (signedIn.ok) {
      await setSessionCookie(signedIn.value.token, signedIn.value.session.expiresAt);
      redirect(safeNextPath(form.get("next")));
    }
  }
  return { message: "Account created. Check your email for a verification link, then sign in." };
}

export async function signInAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = z.object({ email, password: z.string().min(1).max(256) }).safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "Enter your email and password", values: echoEmail(form) };
  if (await throttled("signin", parsed.data.email, 8)) return { error: "Too many attempts. Wait a minute and try again.", values: echoEmail(form) };

  const result = await container().auth.signIn({ ...parsed.data, userAgent: await userAgent() });
  if (!result.ok && result.error.code === "email_not_verified") {
    // The password was correct; send a fresh link (at most 3 per hour per address) so the user is not stuck.
    if (await allow(`verify-resend:id:${parsed.data.email}`, 3, 3600)) await container().auth.resendVerification(parsed.data.email);
    return { error: "Verify your email before signing in. We sent a new verification link; check your inbox.", values: echoEmail(form) };
  }
  if (!result.ok) return { error: result.error.message, values: echoEmail(form) };
  await setSessionCookie(result.value.token, result.value.session.expiresAt);
  redirect(safeNextPath(form.get("next")));
}

export async function signOutAction(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await container().auth.signOut(token);
  await clearSessionCookie();
  redirect("/sign-in");
}

export async function requestPasswordResetAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = email.safeParse(form.get("email"));
  if (parsed.success && !(await throttled("reset", parsed.data, 3))) await container().auth.requestPasswordReset(parsed.data);
  // Same answer whether or not the account exists.
  return { message: "If an account exists for that address, a reset link has been sent." };
}

export async function resetPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = z.object({ token: z.string().min(10).max(200), password }).safeParse({ token: form.get("token"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again" };
  const result = await container().auth.resetPassword({ token: parsed.data.token, newPassword: parsed.data.password });
  if (!result.ok) return { error: result.error.message };
  redirect("/sign-in?reset=1");
}

export async function verifyEmailAction(_prev: FormState, form: FormData): Promise<FormState> {
  const token = z.string().min(10).max(200).safeParse(form.get("token"));
  if (!token.success) return { error: "This link is invalid or has expired" };
  const result = await container().auth.verifyEmail(token.data);
  if (!result.ok) return { error: result.error.message };
  if (await getCurrentUser()) redirect("/dashboard");
  redirect("/sign-in?verified=1");
}
