import type { ReactNode } from "react";
import { Footer } from "@nexus-cms/ui";
import { siteHref } from "@/lib/public-site";
import type { SiteContext } from "./data";
import { SiteHeader } from "./site-header";
import { siteThemeCss } from "./theme";

type Logo = { image: { src: string; width?: number; height?: number }; alt: string } | null;

const resolveLinks = (base: string, links: { label: string; href: string }[]) =>
  links.flatMap((l) => {
    const href = siteHref(base, l.href);
    return href ? [{ label: l.label, href }] : [];
  });

/** Themed wrapper of every public page: theme stylesheet, header with navigation, main landmark and footer. */
export function SiteChrome({ ctx, logo, nonce, children }: { ctx: SiteContext; logo: Logo; nonce: string | undefined; children: ReactNode }) {
  const s = ctx.site.settings;
  const { css, supportsDark } = siteThemeCss(s.themeKey, s.themeOverrides);
  const nav = resolveLinks(ctx.base, s.navigation);
  const footerLinks = resolveLinks(ctx.base, s.footerLinks);
  const brand = (
    <a
      href={ctx.base}
      className="flex items-center gap-2 rounded-md text-[var(--site-fg)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--site-primary)]"
      data-testid="site-brand"
    >
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logo.image.src}
          alt={logo.alt || ctx.site.name}
          {...(logo.image.width ? { width: logo.image.width } : {})}
          {...(logo.image.height ? { height: logo.image.height } : {})}
          className="h-8 w-auto max-w-40 object-contain"
        />
      ) : null}
      <span className={logo ? "sr-only sm:not-sr-only" : undefined}>{ctx.site.name}</span>
    </a>
  );
  return (
    <div className="nx-site flex min-h-screen flex-col" data-testid="public-site">
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: css }} />
      <a
        href="#content"
        className="sr-only z-50 rounded-md bg-[var(--site-primary)] px-3 py-2 text-[var(--site-primary-fg)] focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <SiteHeader brand={brand} links={nav} homeHref={ctx.base} themeToggle={supportsDark} />
      <main id="content" className="flex-1">
        {children}
      </main>
      <Footer className="bg-[var(--site-surface)]" text={s.footerText || `\u00a9 ${new Date().getFullYear()} ${ctx.site.name}`} links={footerLinks} />
    </div>
  );
}
