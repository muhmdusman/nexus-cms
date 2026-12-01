import { SiteHomeLink } from "@/components/site/site-home-link";

/** 404 inside the site chrome (header, footer and theme come from the site layout). Next adds a noindex robots tag. */
export default function SiteNotFound() {
  return (
    <div className="nx-container py-20 sm:py-28">
      <div className="mx-auto max-w-xl text-center" data-testid="site-not-found">
        <p className="text-sm font-semibold uppercase tracking-wide text-[var(--site-primary)]">404</p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight">Page not found</h1>
        <p className="mt-4 text-lg text-[var(--site-muted-fg)]">The page you are looking for does not exist, was moved, or is no longer published.</p>
        <div className="mt-8 flex justify-center">
          <SiteHomeLink />
        </div>
      </div>
    </div>
  );
}
