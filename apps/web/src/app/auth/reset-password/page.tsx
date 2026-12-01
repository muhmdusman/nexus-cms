import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@nexus-cms/ui";
import { resetPasswordAction } from "@/actions/auth";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = (await searchParams).token;
  const t = typeof token === "string" ? token : "";
  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Changing your password signs you out everywhere else."
      footer={
        <Link href="/forgot-password" className="font-medium text-primary hover:underline">
          Request a new link
        </Link>
      }
    >
      {t ? (
        <AuthForm
          action={resetPasswordAction}
          submit="Change password"
          hidden={{ token: t }}
          fields={[{ name: "password", label: "New password", type: "password", autoComplete: "new-password", hint: "At least 12 characters." }]}
        />
      ) : (
        <Alert tone="danger">This link is incomplete. Open the link from the email again, or request a new one.</Alert>
      )}
    </AuthShell>
  );
}
