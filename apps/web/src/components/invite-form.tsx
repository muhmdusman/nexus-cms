"use client";

import { useActionState, useState } from "react";
import { Alert, Button, Field, Input, Select } from "@nexus-cms/ui";
import { inviteMemberAction } from "@/actions/members";

export function InviteForm({ organizationId, roles }: { organizationId: string; roles: Array<{ value: string; label: string; description: string }> }) {
  const [state, action, pending] = useActionState(inviteMemberAction, null);
  const [role, setRole] = useState("EDITOR");
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="organizationId" value={organizationId} />
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state?.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
        <Field label="Email address" htmlFor="invite-email">
          <Input
            name="email"
            type="email"
            required
            autoComplete="off"
            placeholder="colleague@example.com"
            defaultValue={state?.values?.email ?? ""}
            key={state?.message ?? "form"}
          />
        </Field>
        <Field label="Role" htmlFor="invite-role">
          <Select name="role" value={role} onChange={(e) => setRole(e.target.value)} options={roles.map((r) => ({ value: r.value, label: r.label }))} />
        </Field>
        <Button type="submit" loading={pending}>
          Send invitation
        </Button>
      </div>
      <p className="text-sm text-muted-fg" aria-live="polite">
        {roles.find((r) => r.value === role)?.description}
      </p>
    </form>
  );
}
