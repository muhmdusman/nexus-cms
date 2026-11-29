import Link from "next/link";
import { signOutAction } from "@/actions/auth";
import { Button } from "@/components/ui";
import { requireUser } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/dashboard");
  return (
    <div className="min-h-screen">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Link href="/dashboard" className="font-semibold tracking-tight text-brand-700">
            NEXUS CMS
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-neutral-600" data-testid="current-user">
              {user.email}
            </span>
            <form action={signOutAction}>
              <Button type="submit" variant="ghost">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-8">{children}</div>
    </div>
  );
}
