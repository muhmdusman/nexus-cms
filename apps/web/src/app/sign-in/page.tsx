import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signInAction } from "@/actions/auth";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";
import { Alert } from "@/components/ui";
import { getCurrentUser, safeNextPath } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : undefined);
  if (await getCurrentUser()) redirect(next);
  return (
    <AuthShell
      title="Sign in"
      footer={
        <>
          New here?{" "}
          <Link href={`/sign-up?next=${encodeURIComponent(next)}`} className="font-medium text-brand-700 hover:underline">
            Create an account
          </Link>{" "}
          &middot;{" "}
          <Link href="/forgot-password" className="font-medium text-brand-700 hover:underline">
            Forgot password?
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        {sp.verified ? <Alert kind="success">Email verified. You can sign in now.</Alert> : null}
        {sp.reset ? <Alert kind="success">Password changed. Sign in with your new password.</Alert> : null}
        <AuthForm
          action={signInAction}
          submit="Sign in"
          hidden={{ next }}
          fields={[
            { name: "email", label: "Email", type: "email", autoComplete: "email" },
            { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
          ]}
        />
      </div>
    </AuthShell>
  );
}
