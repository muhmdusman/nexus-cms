import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@nexus-cms/ui";
import { signInAction } from "@/actions/auth";
import { oidcErrorMessage } from "@/app/auth/oidc/state";
import { AuthForm } from "@/components/auth-form";
import { AuthShell, OidcButton } from "@/components/auth-shell";
import { container } from "@/server/container";
import { getCurrentUser, safeNextPath } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : undefined);
  if (await getCurrentUser()) redirect(next);
  const oidc = container().oidc;
  const ssoError = oidcErrorMessage(sp.error);
  return (
    <AuthShell
      title="Sign in"
      subtitle="Welcome back. Sign in to manage your websites."
      footer={
        <>
          New here?{" "}
          <Link href={`/sign-up?next=${encodeURIComponent(next)}`} className="font-medium text-primary hover:underline">
            Create an account
          </Link>{" "}
          &middot;{" "}
          <Link href="/forgot-password" className="font-medium text-primary hover:underline">
            Forgot password?
          </Link>
        </>
      }
    >
      <div className="grid gap-4">
        {sp.verified ? <Alert tone="success">Email verified. You can sign in now.</Alert> : null}
        {sp.reset ? <Alert tone="success">Password changed. Sign in with your new password.</Alert> : null}
        {ssoError ? (
          <Alert tone="danger" title="Single sign-on did not complete">
            {ssoError}
          </Alert>
        ) : null}
        {oidc ? <OidcButton displayName={oidc.displayName} next={next} /> : null}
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
