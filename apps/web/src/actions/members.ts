"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { acceptInvitation, changeMemberRole, inviteMember, removeMember, revokeInvitation } from "@nexus-cms/content";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { requireUser } from "@/server/session";
import type { FormState } from "./auth";

const text = (form: FormData, key: string): string => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");

export async function inviteMemberAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await allow(`invite:${user.id}`, 20, 3600))) return { error: "You have sent many invitations. Try again later." };
  const c = container();
  const r = await inviteMember(
    { db: c.db, email: c.email, appUrl: c.config.NEXUS_APP_URL },
    { userId: user.id, organizationId: text(form, "organizationId"), email: text(form, "email"), role: text(form, "role") },
  );
  if (!r.ok) return { error: r.error.message };
  revalidatePath(`/dashboard/orgs/${text(form, "organizationId")}/members`);
  return { message: `Invitation sent to ${text(form, "email").trim().toLowerCase()}.` };
}

export async function revokeInvitationAction(form: FormData): Promise<void> {
  const user = await requireUser();
  await revokeInvitation(container().db, user.id, text(form, "invitationId"));
  revalidatePath(`/dashboard/orgs/${text(form, "organizationId")}/members`);
}

export async function changeRoleAction(form: FormData): Promise<void> {
  const user = await requireUser();
  await changeMemberRole(container().db, user.id, { organizationId: text(form, "organizationId"), memberId: text(form, "memberId"), role: text(form, "role") });
  revalidatePath(`/dashboard/orgs/${text(form, "organizationId")}/members`);
}

export async function removeMemberAction(form: FormData): Promise<void> {
  const user = await requireUser();
  await removeMember(container().db, user.id, { organizationId: text(form, "organizationId"), memberId: text(form, "memberId") });
  revalidatePath(`/dashboard/orgs/${text(form, "organizationId")}/members`);
}

export async function acceptInvitationAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await acceptInvitation(container().db, user.id, text(form, "token"));
  if (!r.ok) return { error: r.error.message };
  redirect("/dashboard");
}
