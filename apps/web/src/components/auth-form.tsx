"use client";

import { useActionState } from "react";
import type { FormState } from "@/actions/auth";
import { Alert, Button, Field, Input } from "@nexus-cms/ui";

interface AuthField {
  name: string;
  label: string;
  type?: "email" | "password" | "text";
  autoComplete?: string;
  hint?: string;
}

/** Form for the auth pages. Errors render as an Alert inside the form (`form [role=alert]`). */
export function AuthForm({
  action,
  fields,
  submit,
  hidden,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  fields: AuthField[];
  submit: string;
  hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="grid gap-4">
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state?.message ? <Alert tone="success">{state.message}</Alert> : null}
      {fields.map((f) => (
        <Field key={f.name} label={f.label} htmlFor={f.name} {...(f.hint ? { hint: f.hint } : {})}>
          <Input
            name={f.name}
            type={f.type ?? "text"}
            required
            {...(f.autoComplete ? { autoComplete: f.autoComplete } : {})}
            {...(f.type === "password" ? {} : { defaultValue: state?.values?.[f.name] ?? "" })}
          />
        </Field>
      ))}
      <Button type="submit" className="w-full" loading={pending}>
        {submit}
      </Button>
    </form>
  );
}
