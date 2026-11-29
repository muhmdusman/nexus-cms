"use client";

import { useActionState } from "react";
import type { FormState } from "@/actions/auth";
import { Alert, Button, Input, Label } from "./ui";

interface Field {
  name: string;
  label: string;
  type?: "email" | "password" | "text";
  autoComplete?: string;
  hint?: string;
}

export function AuthForm({
  action,
  fields,
  submit,
  hidden,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  fields: Field[];
  submit: string;
  hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="space-y-4" noValidate={false}>
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {state?.error ? <Alert kind="error">{state.error}</Alert> : null}
      {state?.message ? <Alert kind="success">{state.message}</Alert> : null}
      {fields.map((f) => (
        <div key={f.name}>
          <Label htmlFor={f.name}>{f.label}</Label>
          <Input id={f.name} name={f.name} type={f.type ?? "text"} autoComplete={f.autoComplete} required defaultValue={f.type === "password" ? undefined : state?.values?.[f.name]} />
          {f.hint ? <p className="mt-1 text-xs text-neutral-500">{f.hint}</p> : null}
        </div>
      ))}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Please wait\u2026" : submit}
      </Button>
    </form>
  );
}
