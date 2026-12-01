import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signUpAction } from "@/actions/auth";
import { AuthForm } from "@/components/auth-form";
import { AuthShell, OidcButton } from "@/components/auth-shell";
import { container } from "@/server/container";
import { getCurrentUser, safeNextPath } from "@/server/session";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : undefined);
  if (await getCurrentUser()) redirect(next);
  const oidc = container().oidc;
  return (
    <AuthShell
      title="Create your account"
      subtitle="Start managing content on your own infrastructure."
      footer={
        <>
          Already have an account?{" "}
          <Link href={`/sign-in?next=${encodeURIComponent(next)}`} className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <div className="grid gap-4">
        {oidc ? <OidcButton displayName={oidc.displayName} next={next} /> : null}
        <AuthForm
          action={signUpAction}
          submit="Create account"
          hidden={{ next }}
          fields={[
            { name: "email", label: "Email", type: "email", autoComplete: "email" },
            {
              name: "password",
              label: "Password",
              type: "password",
              autoComplete: "new-password",
              hint: "At least 12 characters. A few random words work well.",
            },
          ]}
        />
      </div>
    </AuthShell>
  );
}
