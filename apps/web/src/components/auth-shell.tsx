import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent, ThemeToggle } from "@nexus-cms/ui";

/** Centered layout for the sign-in, sign-up, password and invitation pages. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col bg-muted/40">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
        <div className="text-center">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-wide text-primary hover:underline">
            <span aria-hidden className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-fg">
              N
            </span>
            NEXUS CMS
          </Link>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-fg">{title}</h1>
          {subtitle ? <p className="mt-2 text-sm text-muted-fg">{subtitle}</p> : null}
        </div>
        <Card>
          <CardContent className="pt-6">{children}</CardContent>
        </Card>
        {footer ? <div className="text-center text-sm text-muted-fg">{footer}</div> : null}
      </main>
    </div>
  );
}

/** "Continue with …" link for single sign-on. A plain anchor: the route handler redirects to the provider. */
export function OidcButton({ displayName, next }: { displayName: string; next: string }) {
  return (
    <div className="grid gap-4">
      <a
        href={`/auth/oidc/start?next=${encodeURIComponent(next)}`}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium text-fg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="oidc-sign-in"
      >
        Continue with {displayName}
      </a>
      <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-fg" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}
