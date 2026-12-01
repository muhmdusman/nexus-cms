import type { Metadata } from "next";
import { Alert } from "@nexus-cms/ui";
import { verifyEmailAction } from "@/actions/auth";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";

export const metadata: Metadata = { title: "Verify email", robots: { index: false } };

// The token is consumed by a POST (button), not by loading this page, so mail scanners that prefetch links cannot use it up.
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = (await searchParams).token;
  const t = typeof token === "string" ? token : "";
  return (
    <AuthShell title="Confirm your email" subtitle="One click and your account is ready.">
      {t ? (
        <AuthForm action={verifyEmailAction} submit="Confirm email address" hidden={{ token: t }} fields={[]} />
      ) : (
        <Alert tone="danger">This link is incomplete. Open the link from the email again.</Alert>
      )}
    </AuthShell>
  );
}
