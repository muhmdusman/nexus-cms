import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@nexus-cms/ui";
import { acceptInvitationAction } from "@/actions/members";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Accept invitation", robots: { index: false } };
export const dynamic = "force-dynamic";

// Accepting is a POST (button). Merely opening the link, for example by a mail scanner, never uses the token.
export default async function AcceptInvitationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = (await searchParams).token;
  const t = typeof token === "string" ? token : "";
  const user = await getCurrentUser();
  const here = `/invite/accept?token=${encodeURIComponent(t)}`;
  if (!user) {
    return (
      <AuthShell title="You have been invited" subtitle="Sign in or create an account with the email address that received the invitation.">
        <div className="grid gap-3">
          <Link href={`/sign-in?next=${encodeURIComponent(here)}`} className={buttonVariants("primary", "md", "w-full")}>
            Sign in
          </Link>
          <Link href={`/sign-up?next=${encodeURIComponent(here)}`} className={buttonVariants("secondary", "md", "w-full")}>
            Create an account
          </Link>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Join the organization" subtitle={`Signed in as ${user.email}. The invitation must have been sent to this address.`}>
      <AuthForm action={acceptInvitationAction} submit="Accept invitation" hidden={{ token: t }} fields={[]} />
    </AuthShell>
  );
}
