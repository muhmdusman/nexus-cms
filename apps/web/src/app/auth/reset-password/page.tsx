import type { Metadata } from "next";
import { resetPasswordAction } from "@/actions/auth";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = (await searchParams).token;
  return (
    <AuthShell title="Choose a new password">
      <AuthForm
        action={resetPasswordAction}
        submit="Change password"
        hidden={{ token: typeof token === "string" ? token : "" }}
        fields={[{ name: "password", label: "New password", type: "password", autoComplete: "new-password", hint: "At least 12 characters." }]}
      />
    </AuthShell>
  );
}
