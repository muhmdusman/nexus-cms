import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { loadSite, loadSiteLogo } from "@/components/site/data";
import { SiteChrome } from "@/components/site/site-chrome";

export const dynamic = "force-dynamic";

type Params = { org: string; site: string };

/**
 * Route layout of a public site. Status codes: this layout and `[...path]/layout.tsx` resolve the site and the path
 * outside any Suspense boundary, so unknown sites and pages answer a real 404 and redirects a real 307/308. The loading
 * skeletons live below them (`(home)/loading.tsx`, `[...path]/loading.tsx`), never at this level.
 */
export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const p = await params;
  const ctx = await loadSite(p.org, p.site);
  if (!ctx) return { title: "Not found", robots: { index: false, follow: false } };
  const s = ctx.site.settings;
  const description = s.description || s.seo.defaultDescription;
  return {
    title: { default: ctx.site.name, template: "%s" },
    ...(description ? { description } : {}),
    applicationName: ctx.site.name,
    ...(s.seo.noindexSite ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function PublicSiteLayout({ children, params }: { children: React.ReactNode; params: Promise<Params> }) {
  const p = await params;
  const ctx = await loadSite(p.org, p.site);
  if (!ctx) notFound();
  const [logo, nonce] = await Promise.all([loadSiteLogo(p.org, p.site), headers().then((h) => h.get("x-nonce") ?? undefined)]);
  return (
    <SiteChrome ctx={ctx} logo={logo} nonce={nonce}>
      {children}
    </SiteChrome>
  );
}
