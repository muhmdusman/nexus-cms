"use client";

import { useActionState, useState } from "react";
import { inviteMemberAction } from "@/actions/members";
import { Alert, Button, Input, Label } from "./ui";

export function InviteForm({ organizationId, roles }: { organizationId: string; roles: Array<{ value: string; label: string; description: string }> }) {
  const [state, action, pending] = useActionState(inviteMemberAction, null);
  const [role, setRole] = useState("EDITOR");
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="organizationId" value={organizationId} />
      {state?.error ? <Alert kind="error">{state.error}</Alert> : null}
      {state?.message ? <Alert kind="success">{state.message}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <div>
          <Label htmlFor="invite-email">Email address</Label>
          <Input id="invite-email" name="email" type="email" required autoComplete="off" placeholder="colleague@example.com" />
        </div>
        <div>
          <Label htmlFor="invite-role">Role</Label>
          <select id="invite-role" name="role" value={role} onChange={(e) => setRole(e.target.value)} className="block w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm">
            {roles.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending\u2026" : "Send invitation"}
        </Button>
      </div>
      <p className="text-xs text-neutral-500">{roles.find((r) => r.value === role)?.description}</p>
    </form>
  );
}
