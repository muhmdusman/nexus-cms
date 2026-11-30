"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { updateProfile } from "@nexus-cms/content";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { clientIp, requireUser, SESSION_COOKIE } from "@/server/session";
import type { FormState } from "./auth";
import type { ActionResult } from "./result";

const field = (form: FormData, key: string): string => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");

export async function updateProfileAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("/dashboard/profile");
  const displayName = field(form, "displayName");
  const r = await updateProfile(container().db, user.id, { displayName });
  if (!r.ok) return { error: r.error.message, values: { displayName } };
  revalidatePath("/dashboard", "layout");
  return { message: "Profile saved.", values: { displayName: r.value.displayName ?? "" } };
}

const passwords = z
  .object({
    currentPassword: z.string().max(256),
    newPassword: z.string().min(12, "Use at least 12 characters for the new password").max(256),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { message: "The new passwords do not match", path: ["confirmPassword"] });

/**
 * Changes the password. The provider signs out every other session; this browser's session token stays valid,
 * so the session cookie is left as is.
 */
export async function changePasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser("/dashboard/profile");
  const parsed = passwords.safeParse({
    currentPassword: field(form, "currentPassword"),
    newPassword: field(form, "newPassword"),
    confirmPassword: field(form, "confirmPassword"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again" };
  const ip = await clientIp();
  if (!(await allow(`password-change:user:${user.id}`, 5, 900)) || !(await allow(`password-change:ip:${ip}`, 20, 900))) {
    return { error: "Too many attempts. Wait 15 minutes and try again." };
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return { error: "Your session has expired. Sign in again." };
  const r = await container().auth.changePassword({ token, currentPassword: parsed.data.currentPassword, newPassword: parsed.data.newPassword });
  if (!r.ok) return { error: r.error.message };
  revalidatePath("/dashboard/profile");
  return { message: "Password changed. Other devices have been signed out." };
}

export async function signOutOtherSessionsAction(): Promise<ActionResult<{ done: true }>> {
  await requireUser("/dashboard/profile");
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return { ok: false, code: "invalid_token", message: "Your session has expired. Sign in again." };
  await container().auth.signOutOtherSessions(token);
  revalidatePath("/dashboard/profile");
  return { ok: true, value: { done: true } };
}
