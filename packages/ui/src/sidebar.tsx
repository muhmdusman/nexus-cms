import type { ReactNode } from "react";
import { cn } from "./cn.ts";
import { focusRing } from "./classes.ts";

export interface SidebarItem {
  label: string;
  href: string;
  icon?: ReactNode;
  active?: boolean;
  badge?: ReactNode;
}

export interface SidebarSection {
  title?: string;
  items: readonly SidebarItem[];
}

export interface SidebarProps {
  sections: readonly SidebarSection[];
  /** Accessible name of the navigation landmark. Default "Sidebar". */
  label?: string;
  className?: string;
}

export function Sidebar({ sections, label = "Sidebar", className }: SidebarProps) {
  return (
    <nav aria-label={label} className={cn("flex w-full flex-col gap-6 p-3 text-sm", className)}>
      {sections.map((section, si) => {
        return (
          <div key={section.title ?? si} className="grid gap-1">
            {section.title ? (
              <p aria-hidden="true" className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-fg">
                {section.title}
              </p>
            ) : null}
            <ul className="grid gap-0.5" {...(section.title ? { "aria-label": section.title } : {})}>
              {section.items.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    aria-current={item.active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 font-medium transition-colors motion-reduce:transition-none [&_svg]:size-4 [&_svg]:shrink-0",
                      item.active ? "bg-muted text-fg" : "text-muted-fg hover:bg-muted hover:text-fg",
                      focusRing,
                    )}
                  >
                    {item.icon ? (
                      <span aria-hidden="true" className="inline-flex">
                        {item.icon}
                      </span>
                    ) : null}
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge !== undefined && item.badge !== null ? (
                      <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-fg">{item.badge}</span>
                    ) : null}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
