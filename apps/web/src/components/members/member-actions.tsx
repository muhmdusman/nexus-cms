"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Select, toast } from "@nexus-cms/ui";
import { changeRoleAction, removeMemberAction, revokeInvitationAction, setSiteRoleAction } from "@/actions/members";

const roleLabel = (role: string) => role.charAt(0) + role.slice(1).toLowerCase().replace(/_/g, " ");

/** Role select + Save and Remove for one organization member. Keeps the e2e labels ("Role for …", "Save", "Remove …"). */
export function MemberRowActions({
  organizationId,
  memberId,
  email,
  role,
  roles,
  isSelf,
}: {
  organizationId: string;
  memberId: string;
  email: string;
  role: string;
  roles: readonly string[];
  isSelf: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(role);
  const [saving, startSave] = useTransition();
  const [removing, startRemove] = useTransition();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        className="flex items-center gap-2"
        action={() =>
          startSave(async () => {
            const r = await changeRoleAction({ organizationId, memberId, role: value });
            if (r.ok) toast({ title: `${email} is now ${roleLabel(r.value.role).toLowerCase()}`, tone: "success" });
            else {
              setValue(role);
              toast({ title: "Role not changed", description: r.message, tone: "danger" });
            }
            router.refresh();
          })
        }
      >
        <Select
          name="role"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={`Role for ${email}`}
          className="w-48"
          options={roles.map((r) => ({ value: r, label: roleLabel(r) }))}
        />
        <Button type="submit" variant="secondary" size="sm" loading={saving} disabled={value === role}>
          Save
        </Button>
      </form>
      <form
        action={() =>
          startRemove(async () => {
            const r = await removeMemberAction({ organizationId, memberId });
            if (r.ok) toast({ title: isSelf ? "You left the organization" : `${email} was removed`, tone: "success" });
            else toast({ title: "Member not removed", description: r.message, tone: "danger" });
            if (r.ok && isSelf) router.push("/dashboard");
            else router.refresh();
          })
        }
      >
        <Button type="submit" variant="ghost" size="sm" aria-label={`Remove ${email}`} loading={removing} className="text-danger">
          Remove
        </Button>
      </form>
    </div>
  );
}

export function RevokeInvitationButton({ organizationId, invitationId, email }: { organizationId: string; invitationId: string; email: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={pending}
      aria-label={`Revoke invitation for ${email}`}
      onClick={() =>
        start(async () => {
          const r = await revokeInvitationAction({ organizationId, invitationId });
          if (r.ok) toast({ title: "Invitation revoked", tone: "success" });
          else toast({ title: "Invitation not revoked", description: r.message, tone: "danger" });
          router.refresh();
        })
      }
    >
      Revoke
    </Button>
  );
}

export const NO_SITE_ROLE = "";

/** Site-role select for one member; saves on change. "No extra role" removes the site grant. */
export function SiteRoleSelect({
  siteId,
  memberId,
  email,
  role,
  roles,
  disabled,
}: {
  siteId: string;
  memberId: string;
  email: string;
  role: string | null;
  roles: readonly string[];
  disabled: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(role ?? NO_SITE_ROLE);
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label={`Site role for ${email}`}
        className="w-48"
        value={value}
        disabled={disabled || pending}
        data-testid="site-role-select"
        onChange={(e) => {
          const next = e.target.value;
          const previous = value;
          setValue(next);
          start(async () => {
            const r = await setSiteRoleAction({ siteId, memberId, role: next === NO_SITE_ROLE ? null : next });
            if (r.ok)
              toast({
                title: r.value.role ? `${email}: ${roleLabel(r.value.role).toLowerCase()} on this site` : `${email}: site role removed`,
                tone: "success",
              });
            else {
              setValue(previous);
              toast({ title: "Site role not changed", description: r.message, tone: "danger" });
            }
            router.refresh();
          });
        }}
        options={[{ value: NO_SITE_ROLE, label: "No extra role" }, ...roles.map((r) => ({ value: r, label: roleLabel(r) }))]}
      />
      {pending ? <span className="text-xs text-muted-fg">Saving&hellip;</span> : null}
    </div>
  );
}
