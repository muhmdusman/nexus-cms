import { Suspense } from "react";
import { listContentTypes } from "@nexus-cms/content";
import { SkeletonNavigation } from "@nexus-cms/ui";
import { SiteSidebar } from "@/components/dashboard/site-sidebar";
import { container } from "@/server/container";
import { loadSite, publicSitePath } from "@/server/site";

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { user, site } = await loadSite(siteId);
  const types = await listContentTypes(container().db, user.id, site.id);
  const sidebarTypes = types.ok ? types.value.map((t) => ({ key: t.key, name: t.name, entryCount: t.entryCount })) : [];

  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside aria-label="Website navigation" className="lg:-ml-3">
        <Suspense fallback={<SkeletonNavigation label="Loading navigation…" />}>
          <SiteSidebar siteId={site.id} siteName={site.name} publicPath={publicSitePath(site)} types={sidebarTypes} />
        </Suspense>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
