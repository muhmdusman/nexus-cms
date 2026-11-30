"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Activity,
  Blocks,
  Code2,
  ExternalLink,
  FileText,
  ImageIcon,
  LayoutDashboard,
  Menu,
  Search,
  Settings,
  Shapes,
  Users,
  X,
} from "lucide-react";
import { Button, Sidebar, type SidebarSection } from "@nexus-cms/ui";

export interface SidebarType {
  key: string;
  name: string;
  entryCount: number;
}

/** Site navigation. Collapses behind a toggle below the lg breakpoint. */
export function SiteSidebar({ siteId, siteName, publicPath, types }: { siteId: string; siteName: string; publicPath: string; types: SidebarType[] }) {
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const base = `/dashboard/sites/${siteId}`;
  const sub = pathname.startsWith(base) ? pathname.slice(base.length) || "/" : "";
  const activeType = sub === "/content" ? (params?.get("type") ?? "") : null;

  useEffect(() => setOpen(false), [pathname, params]);

  const at = (segment: string) => sub === segment || sub.startsWith(`${segment}/`);
  const sections: SidebarSection[] = [
    { items: [{ label: "Overview", href: base, icon: <LayoutDashboard />, active: sub === "/" }] },
    {
      title: "Content",
      items: [
        { label: "All content", href: `${base}/content`, icon: <FileText />, active: activeType === "" },
        ...types.map((t) => ({
          label: t.name,
          href: `${base}/content?type=${encodeURIComponent(t.key)}`,
          icon: <FileText />,
          active: activeType === t.key,
          ...(t.entryCount > 0 ? { badge: t.entryCount } : {}),
        })),
      ],
    },
    {
      title: "Library",
      items: [
        { label: "Media", href: `${base}/media`, icon: <ImageIcon />, active: at("/media") },
        { label: "Reusable blocks", href: `${base}/blocks`, icon: <Blocks />, active: at("/blocks") },
      ],
    },
    {
      title: "Website",
      items: [
        { label: "Content types", href: `${base}/types`, icon: <Shapes />, active: at("/types") },
        { label: "SEO", href: `${base}/seo`, icon: <Search />, active: at("/seo") },
        { label: "Settings", href: `${base}/settings`, icon: <Settings />, active: at("/settings") },
        { label: "Members", href: `${base}/members`, icon: <Users />, active: at("/members") },
        { label: "Developers", href: `${base}/developers`, icon: <Code2 />, active: at("/developers") },
        { label: "Activity", href: `${base}/activity`, icon: <Activity />, active: at("/activity") },
      ],
    },
  ];

  return (
    <div className="lg:sticky lg:top-20" data-testid="site-sidebar">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 lg:hidden">
        <p className="truncate text-sm font-semibold text-fg">{siteName}</p>
        <Button variant="secondary" size="sm" aria-expanded={open} aria-controls="site-nav" onClick={() => setOpen((o) => !o)}>
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          {open ? "Close menu" : "Site menu"}
        </Button>
      </div>
      <div id="site-nav" className={`${open ? "block" : "hidden"} mt-2 rounded-lg border border-border bg-surface lg:mt-0 lg:block lg:border-0 lg:bg-transparent`}>
        <div className="hidden px-6 pb-1 pt-3 lg:block">
          <p className="truncate text-sm font-semibold text-fg" title={siteName}>
            {siteName}
          </p>
        </div>
        <div className="px-3 pt-3 lg:pt-1">
          <a
            href={publicPath}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="view-site-link"
          >
            <ExternalLink aria-hidden="true" className="size-4" />
            View site
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
        <Sidebar sections={sections} label="Website" className="max-h-none" />
      </div>
    </div>
  );
}
