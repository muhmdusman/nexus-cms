"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "./cn.ts";
import { focusRing } from "./classes.ts";
import { buttonVariants } from "./button-variants.ts";

export interface NavLink {
  label: string;
  href: string;
  active?: boolean;
}

export interface NavbarProps {
  /** Brand content, usually a link to the home page. */
  brand: ReactNode;
  links: readonly NavLink[];
  actions?: ReactNode;
  /** Accessible name of the navigation landmark. Default "Main". */
  label?: string;
  className?: string;
}

export function Navbar({ brand, links, actions, label = "Main", className }: NavbarProps) {
  const [open, setOpen] = useState(false);
  const menuId = `${useId()}-menu`;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const linkClass = (active?: boolean) =>
    cn(
      "rounded-md px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none",
      active ? "bg-muted text-fg" : "text-muted-fg hover:bg-muted hover:text-fg",
      focusRing,
    );

  return (
    <header className={cn("border-b border-border bg-bg", className)}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex shrink-0 items-center font-semibold text-fg">{brand}</div>
        <nav aria-label={label} className="hidden md:block">
          <ul className="flex items-center gap-1">
            {links.map((l) => (
              <li key={l.href}>
                <a href={l.href} aria-current={l.active ? "page" : undefined} className={linkClass(l.active)}>
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-2">
          {actions ? <div className="hidden items-center gap-2 md:flex">{actions}</div> : null}
          <button
            type="button"
            className={cn(buttonVariants("ghost", "icon"), "md:hidden")}
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </div>
      <div id={menuId} hidden={!open} className="border-t border-border px-4 pb-4 pt-2 md:hidden">
        <nav aria-label={`${label} (mobile)`}>
          <ul className="grid gap-1">
            {links.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  aria-current={l.active ? "page" : undefined}
                  className={cn(linkClass(l.active), "block")}
                  onClick={() => setOpen(false)}
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {actions ? <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
