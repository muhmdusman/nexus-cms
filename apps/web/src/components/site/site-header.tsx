"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Navbar, ThemeToggle } from "@nexus-cms/ui";

export interface SiteHeaderProps {
  brand: ReactNode;
  /** Hrefs are already resolved (site-relative paths prefixed with the site base path). */
  links: { label: string; href: string }[];
  /** Site home, used to mark the home link active only on the home page. */
  homeHref: string;
  /** Shows the light/dark toggle (only for themes with a dark variant). */
  themeToggle: boolean;
}

/** Site navigation: the UI kit navbar (mobile menu below md) with the current page marked. */
export function SiteHeader({ brand, links, homeHref, themeToggle }: SiteHeaderProps) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === homeHref ? pathname === homeHref : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <Navbar
      brand={brand}
      label="Site"
      links={links.map((l) => ({ label: l.label, href: l.href, ...(l.href.startsWith("/") && isActive(l.href.split(/[?#]/)[0]!) ? { active: true } : {}) }))}
      {...(themeToggle ? { actions: <ThemeToggle /> } : {})}
      className="bg-[var(--site-bg)]"
    />
  );
}
