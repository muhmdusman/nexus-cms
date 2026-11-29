import type { Metadata } from "next";
import { verifyEmailAction } from "@/actions/auth";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";

export const metadata: Metadata = { title: "Verify email", robots: { index: false } };

// The token is consumed by a POST (button), not by loading this page, so mail scanners that prefetch links cannot use it up.
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = (await searchParams).token;
  return (
    <AuthShell title="Confirm your email">
      <AuthForm action={verifyEmailAction} submit="Confirm email address" hidden={{ token: typeof token === "string" ? token : "" }} fields={[]} />
    </AuthShell>
  );
}
