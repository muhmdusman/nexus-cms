"use client";

import { useActionState } from "react";
import type { FormState } from "@/actions/auth";
import { Alert, Button, Input, Label } from "./ui";

/** A one-or-two field form bound to a server action, used for create-organization, create-site and new-article. */
export function SimpleForm({
  action,
  name,
  label,
  placeholder,
  submit,
  hidden,
  inline = true,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  name: string;
  label: string;
  placeholder?: string;
  submit: string;
  hidden?: Record<string, string>;
  inline?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const id = `${name}-${Object.values(hidden ?? {}).join("-")}`;
  return (
    <form action={formAction} className="space-y-2">
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {state?.error ? <Alert kind="error">{state.error}</Alert> : null}
      <div className={inline ? "flex items-end gap-2" : "space-y-2"}>
        <div className={inline ? "flex-1" : undefined}>
          <Label htmlFor={id}>{label}</Label>
          <Input id={id} name={name} placeholder={placeholder} required maxLength={200} />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Working\u2026" : submit}
        </Button>
      </div>
    </form>
  );
}
