import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { AuthUser } from "@nexus-cms/core";
import { container } from "./container";

export const SESSION_COOKIE = "nexus_session";

/** The signed-in user for this request, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await container().auth.getSession(token);
  return session?.user ?? null;
});

export async function requireUser(next?: string): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
  return user;
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const secure = container().config.NEXUS_APP_URL.startsWith("https://");
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", expires: expiresAt });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Only same-site relative paths are valid redirect targets (blocks open redirects such as //evil.example). */
export function safeNextPath(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return fallback;
  return value;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  // Behind a trusted reverse proxy the first entry is the client. Without one this can be spoofed,
  // which only weakens rate limiting, never authentication.
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}
