import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "./ui";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="text-center">
        <Link href="/" className="text-sm font-semibold tracking-wide text-brand-700">
          NEXUS CMS
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-neutral-600">{subtitle}</p> : null}
      </div>
      <Card>{children}</Card>
      {footer ? <div className="text-center text-sm text-neutral-600">{footer}</div> : null}
    </main>
  );
}
