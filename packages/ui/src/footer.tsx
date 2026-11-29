import type { ReactNode } from "react";
import { cn } from "./cn.ts";
import { focusRing } from "./classes.ts";

export interface FooterLink {
  label: string;
  href: string;
}

export interface FooterColumn {
  title: string;
  links: readonly FooterLink[];
}

export interface FooterProps {
  /** Small print, e.g. "© 2025 Acme". */
  text?: ReactNode;
  links?: readonly FooterLink[];
  columns?: readonly FooterColumn[];
  className?: string;
}

const linkClass = cn("rounded-sm text-muted-fg hover:text-fg hover:underline", focusRing);

export function Footer({ text, links, columns, className }: FooterProps) {
  return (
    <footer className={cn("border-t border-border bg-bg text-sm", className)}>
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6">
        {columns && columns.length > 0 ? (
          <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
            {columns.map((col) => (
              <div key={col.title} className="grid content-start gap-3">
                <h2 className="font-semibold text-fg">{col.title}</h2>
                <ul className="grid gap-2">
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <a href={l.href} className={linkClass}>
                        {l.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          {text ? <p className="text-muted-fg">{text}</p> : <span />}
          {links && links.length > 0 ? (
            <nav aria-label="Footer">
              <ul className="flex flex-wrap gap-x-4 gap-y-2">
                {links.map((l) => (
                  <li key={l.href}>
                    <a href={l.href} className={linkClass}>
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
