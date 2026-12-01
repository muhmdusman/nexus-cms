import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getBlock } from "@nexus-cms/blocks";
import { listReusableBlocks, listSiteMedia } from "@nexus-cms/content";
import { PageHeader } from "@nexus-cms/ui";
import { BlockEditor } from "@/components/dashboard/block-editor";
import { DeleteBlockButton } from "@/components/dashboard/delete-buttons";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Reusable block" };

export default async function BlockPage({ params }: { params: Promise<{ siteId: string; blockId: string }> }) {
  const { siteId, blockId } = await params;
  const { user, site } = await loadSite(siteId);
  const db = container().db;
  // The service has no single-block read; the list is small and already scoped by Row Level Security.
  const [blocks, media] = await Promise.all([listReusableBlocks(db, user.id, site.id), listSiteMedia(db, user.id, site.id, { onlyReady: true, limit: 500 })]);
  const block = blocks.ok ? blocks.value.find((b) => b.id === blockId) : undefined;
  if (!block) notFound();
  const def = getBlock(block.blockType);
  const base = `/dashboard/sites/${site.id}/blocks`;
  return (
    <div className="grid gap-6">
      <PageHeader
        title={block.name}
        description={def ? `${def.label} block` : block.blockType}
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${site.id}` }, { label: "Reusable blocks", href: base }, { label: block.name }]}
        actions={<DeleteBlockButton siteId={site.id} id={block.id} name={block.name} redirectTo={base} />}
      />
      <BlockEditor
        key={block.updatedAt}
        siteId={site.id}
        siteName={site.name}
        blockType={block.blockType}
        id={block.id}
        name={block.name}
        data={block.data}
        usageCount={block.usageCount}
        media={media.ok ? media.value.map((m) => ({ id: m.id, filename: m.filename })) : []}
        canEdit
      />
    </div>
  );
}
