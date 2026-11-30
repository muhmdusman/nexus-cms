import type { Metadata } from "next";
import { listContentTypes } from "@nexus-cms/content";
import { Alert, PageHeader } from "@nexus-cms/ui";
import { TypeEditor } from "@/components/dashboard/type-editor";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "New content type" };

export default async function NewContentTypePage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { user, site } = await loadSite(siteId);
  const types = await listContentTypes(container().db, user.id, site.id);
  return (
    <div className="grid gap-6">
      <PageHeader
        title="New content type"
        description="For example products, events or team members. Each type gets its own address prefix and fields."
        breadcrumbs={[
          { label: site.name, href: `/dashboard/sites/${site.id}` },
          { label: "Content types", href: `/dashboard/sites/${site.id}/types` },
          { label: "New" },
        ]}
      />
      {site.canManage ? (
        <TypeEditor siteId={site.id} mode="create" canManage targetTypes={types.ok ? types.value.map((t) => ({ key: t.key, name: t.name })) : []} />
      ) : (
        <Alert tone="info">Only website admins can create content types.</Alert>
      )}
    </div>
  );
}
