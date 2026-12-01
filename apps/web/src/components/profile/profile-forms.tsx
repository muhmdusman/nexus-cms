"use client";

import { useActionState } from "react";
import { Alert, Button, ConfirmDialog, Field, Input, toast } from "@nexus-cms/ui";
import { useRouter } from "next/navigation";
import { changePasswordAction, signOutOtherSessionsAction, updateProfileAction } from "@/actions/profile";

export function DisplayNameForm({ displayName }: { displayName: string | null }) {
  const [state, action, pending] = useActionState(updateProfileAction, null);
  return (
    <form action={action} className="grid gap-4">
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state?.message ? <Alert tone="success">{state.message}</Alert> : null}
      <Field label="Display name" hint="Shown to other members and as the author name on content. Leave empty to show your email address.">
        <Input
          name="displayName"
          defaultValue={state?.values?.displayName ?? displayName ?? ""}
          maxLength={80}
          autoComplete="name"
          data-testid="display-name"
          key={state?.values?.displayName ?? "initial"}
        />
      </Field>
      <div>
        <Button type="submit" loading={pending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}

export function ChangePasswordForm({ ssoAvailable }: { ssoAvailable: boolean }) {
  const [state, action, pending] = useActionState(changePasswordAction, null);
  return (
    <form action={action} className="grid gap-4" data-testid="change-password-form">
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state?.message ? <Alert tone="success">{state.message}</Alert> : null}
      <Field label="Current password" {...(ssoAvailable ? { hint: "If you signed up with single sign-on and never set a password, leave this empty." } : {})}>
        <Input name="currentPassword" type="password" autoComplete="current-password" />
      </Field>
      <Field label="New password" hint="At least 12 characters.">
        <Input name="newPassword" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <Field label="Confirm new password">
        <Input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} />
      </Field>
      <p className="text-sm text-muted-fg">Changing your password signs out all your other sessions. You stay signed in here.</p>
      <div>
        <Button type="submit" loading={pending}>
          Update password
        </Button>
      </div>
    </form>
  );
}

export function SignOutOthersButton({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button variant="secondary" disabled={disabled}>
          Sign out other sessions
        </Button>
      }
      title="Sign out all other sessions?"
      description="Every other browser and device signed in to your account is signed out. This one stays signed in."
      confirmLabel="Sign out others"
      onConfirm={async () => {
        const r = await signOutOtherSessionsAction();
        if (r.ok) {
          toast({ title: "Other sessions signed out", tone: "success" });
          router.refresh();
        } else toast({ title: "Could not sign out other sessions", description: r.message, tone: "danger" });
      }}
    />
  );
}
