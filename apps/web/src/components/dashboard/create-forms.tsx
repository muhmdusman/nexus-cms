"use client";

import { useActionState, useId } from "react";
import { Alert, Button, Field, Input } from "@nexus-cms/ui";
import type { FormState } from "@/actions/auth";
import { createEntryFormAction, createOrganizationAction, createSiteAction } from "@/actions/content";

interface SingleFieldFormProps {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  name: string;
  label: string;
  placeholder?: string;
  submit: string;
  pendingLabel?: string;
  hidden?: Record<string, string>;
  hint?: string;
  layout?: "inline" | "stacked";
  autoFocus?: boolean;
  testId?: string;
}

/** One text field + submit, bound to a server action that redirects on success and returns FormState on error. */
export function SingleFieldForm({
  action,
  name,
  label,
  placeholder,
  submit,
  pendingLabel = "Creating…",
  hidden,
  hint,
  layout = "inline",
  autoFocus,
  testId,
}: SingleFieldFormProps) {
  const [state, formAction, pending] = useActionState(action, null);
  const id = useId();
  return (
    <form action={formAction} className="grid gap-3" {...(testId ? { "data-testid": testId } : {})}>
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <div className={layout === "inline" ? "flex flex-col gap-3 sm:flex-row sm:items-end" : "grid gap-3"}>
        <Field label={label} htmlFor={`${id}-${name}`} className="flex-1" {...(hint ? { hint } : {})}>
          <Input
            name={name}
            required
            maxLength={200}
            defaultValue={state?.values?.[name] ?? ""}
            {...(placeholder ? { placeholder } : {})}
            {...(autoFocus ? { autoFocus: true } : {})}
          />
        </Field>
        <Button type="submit" loading={pending} className={layout === "stacked" ? "justify-self-start" : undefined}>
          {pending ? pendingLabel : submit}
        </Button>
      </div>
    </form>
  );
}

export function CreateOrganizationForm({ layout = "inline" }: { layout?: "inline" | "stacked" }) {
  return (
    <SingleFieldForm
      action={createOrganizationAction}
      name="name"
      label="Organization name"
      placeholder="Acme Inc."
      submit="Create organization"
      hint="An organization owns websites and the people who work on them."
      layout={layout}
      testId="create-organization-form"
    />
  );
}

export function CreateSiteForm({ organizationId }: { organizationId: string }) {
  return (
    <SingleFieldForm
      action={createSiteAction}
      name="name"
      label="New website"
      placeholder="My blog"
      submit="Create website"
      hidden={{ organizationId }}
      layout="stacked"
      testId="create-site-form"
    />
  );
}

/** Creates an entry of `typeKey` and opens the editor. */
export function CreateEntryForm({
  siteId,
  typeKey,
  label,
  submit,
  placeholder,
  autoFocus,
}: {
  siteId: string;
  typeKey: string;
  label: string;
  submit: string;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <SingleFieldForm
      action={createEntryFormAction}
      name="title"
      label={label}
      submit={submit}
      hidden={{ siteId, typeKey }}
      layout="inline"
      testId={`create-entry-${typeKey}`}
      {...(placeholder ? { placeholder } : {})}
      {...(autoFocus ? { autoFocus } : {})}
    />
  );
}
