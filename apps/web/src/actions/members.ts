"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { acceptInvitation, changeMemberRole, inviteMember, removeMember, revokeInvitation, setSiteRole } from "@nexus-cms/content";
import { container } from "@/server/container";
import { allow } from "@/server/security";
import { requireUser } from "@/server/session";
import type { FormState } from "./auth";
import { toResult, type ActionResult } from "./result";

const text = (form: FormData, key: string): string => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");
const uuid = z.uuid();
const invalid: ActionResult<never> = { ok: false, code: "invalid_input", message: "Invalid request" };
const orgPath = (organizationId: string) => `/dashboard/orgs/${organizationId}/members`;

export async function inviteMemberAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const echo = { email: text(form, "email"), role: text(form, "role") };
  if (!(await allow(`invite:${user.id}`, 20, 3600))) return { error: "You have sent many invitations. Try again later.", values: echo };
  const c = container();
  const r = await inviteMember(
    { db: c.db, email: c.email, appUrl: c.config.NEXUS_APP_URL },
    { userId: user.id, organizationId: text(form, "organizationId"), email: text(form, "email"), role: text(form, "role") },
  );
  if (!r.ok) return { error: r.error.message, values: echo };
  revalidatePath(orgPath(text(form, "organizationId")));
  return { message: `Invitation sent to ${text(form, "email").trim().toLowerCase()}.` };
}

export async function revokeInvitationAction(input: { organizationId: string; invitationId: string }): Promise<ActionResult<{ revoked: true }>> {
  const user = await requireUser();
  if (!uuid.safeParse(input.organizationId).success || !uuid.safeParse(input.invitationId).success) return invalid;
  const r = await revokeInvitation(container().db, user.id, input.invitationId);
  revalidatePath(orgPath(input.organizationId));
  return toResult(r);
}

export async function changeRoleAction(input: { organizationId: string; memberId: string; role: string }): Promise<ActionResult<{ role: string }>> {
  const user = await requireUser();
  const r = await changeMemberRole(container().db, user.id, input);
  revalidatePath(orgPath(input.organizationId));
  return toResult(r);
}

export async function removeMemberAction(input: { organizationId: string; memberId: string }): Promise<ActionResult<{ removed: true }>> {
  const user = await requireUser();
  const r = await removeMember(container().db, user.id, input);
  revalidatePath(orgPath(input.organizationId));
  return toResult(r);
}

/** Grants, changes or (role null) removes a member's extra role on one site. */
export async function setSiteRoleAction(input: { siteId: string; memberId: string; role: string | null }): Promise<ActionResult<{ role: string | null }>> {
  const user = await requireUser();
  const r = await setSiteRole(container().db, user.id, input);
  revalidatePath(`/dashboard/sites/${input.siteId}/members`);
  return toResult(r);
}

export async function acceptInvitationAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await acceptInvitation(container().db, user.id, text(form, "token"));
  if (!r.ok) return { error: r.error.message };
  redirect("/dashboard");
}
