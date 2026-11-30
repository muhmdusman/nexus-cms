import Link from "next/link";
import { listMyOrganizations } from "@nexus-cms/content";
import { ThemeToggle } from "@nexus-cms/ui";
import { SiteSwitcher } from "@/components/dashboard/site-switcher";
import { UserMenu } from "@/components/dashboard/user-menu";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/dashboard");
  const orgs = await listMyOrganizations(container().db, user.id);
  const switcherOrgs = orgs.map((o) => ({ id: o.id, name: o.name, sites: o.sites.map((s) => ({ id: s.id, name: s.name })) }));

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
        <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-2 px-3 sm:gap-4 sm:px-6">
          <Link
            href="/dashboard"
            className="shrink-0 rounded-md px-1 font-semibold tracking-tight text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="text-primary">NEXUS</span> CMS
          </Link>
          <span aria-hidden="true" className="hidden h-5 w-px bg-border sm:block" />
          <nav aria-label="Organization and website" className="min-w-0 flex-1">
            <SiteSwitcher orgs={switcherOrgs} />
          </nav>
          <div className="flex shrink-0 items-center gap-1">
            <ThemeToggle />
            <UserMenu email={user.email} />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-screen-2xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
        {children}
      </main>
    </div>
  );
}
