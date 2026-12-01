"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ChevronsUpDown, LayoutDashboard, Plus } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@nexus-cms/ui";

export interface SwitcherOrg {
  id: string;
  name: string;
  sites: { id: string; name: string }[];
}

/** Organization and website switcher in the top bar. The current site is derived from the URL. */
export function SiteSwitcher({ orgs }: { orgs: SwitcherOrg[] }) {
  const pathname = usePathname();
  const siteId = /^\/dashboard\/sites\/([^/]+)/.exec(pathname ?? "")?.[1];
  const orgId = /^\/dashboard\/orgs\/([^/]+)/.exec(pathname ?? "")?.[1];
  const currentOrg = orgs.find((o) => (siteId ? o.sites.some((s) => s.id === siteId) : o.id === orgId));
  const currentSite = currentOrg?.sites.find((s) => s.id === siteId);
  if (orgs.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-[55vw] gap-2 sm:max-w-xs" data-testid="site-switcher" aria-label="Switch organization or website">
          <span className="truncate">
            {currentOrg ? <span className="hidden text-muted-fg sm:inline">{currentOrg.name} / </span> : null}
            {currentSite?.name ?? (currentOrg ? "Organization" : "All websites")}
          </span>
          <ChevronsUpDown aria-hidden="true" className="shrink-0 text-muted-fg" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[70vh] w-72 overflow-y-auto">
        <DropdownMenuItem asChild>
          <Link href="/dashboard">
            <LayoutDashboard aria-hidden="true" />
            All websites
          </Link>
        </DropdownMenuItem>
        {orgs.map((org) => (
          <div key={org.id}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="truncate">{org.name}</DropdownMenuLabel>
            {org.sites.length === 0 ? <p className="px-2 py-1.5 text-sm text-muted-fg">No websites yet</p> : null}
            {org.sites.map((s) => (
              <DropdownMenuItem key={s.id} asChild>
                <Link href={`/dashboard/sites/${s.id}`} aria-current={s.id === siteId ? "page" : undefined}>
                  <span className="flex-1 truncate">{s.name}</span>
                  {s.id === siteId ? <Check aria-hidden="true" className="text-primary" /> : null}
                </Link>
              </DropdownMenuItem>
            ))}
          </div>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/dashboard#create-organization">
            <Plus aria-hidden="true" />
            New organization or website
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
