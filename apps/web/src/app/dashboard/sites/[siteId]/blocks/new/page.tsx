import type { Metadata } from "next";
import Link from "next/link";
import { getBlock } from "@nexus-cms/blocks";
import { listSiteMedia } from "@nexus-cms/content";
import { EmptyState, PageHeader, buttonVariants } from "@nexus-cms/ui";
import { Blocks } from "lucide-react";
import { BlockEditor } from "@/components/dashboard/block-editor";
import { blockDefaults } from "@/components/dashboard/block-defaults";
import { param } from "@/components/dashboard/format";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "New reusable block" };

export default async function NewBlockPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { siteId } = await params;
  const blockType = param((await searchParams)["type"]) ?? "";
  const { user, site } = await loadSite(siteId);
  const def = getBlock(blockType);
  const base = `/dashboard/sites/${site.id}/blocks`;
  const crumbs = [{ label: site.name, href: `/dashboard/sites/${site.id}` }, { label: "Reusable blocks", href: base }, { label: "New" }];
  if (!def) {
    return (
      <div className="grid gap-6">
        <PageHeader title="New reusable block" breadcrumbs={crumbs} />
        <EmptyState
          icon={<Blocks />}
          title="Choose a block type"
          description="Pick the kind of block to create from the list of reusable blocks."
          action={
            <Link href={base} className={buttonVariants("primary")}>
              Back to blocks
            </Link>
          }
        />
      </div>
    );
  }
  const media = await listSiteMedia(container().db, user.id, site.id, { onlyReady: true, limit: 500 });
  return (
    <div className="grid gap-6">
      <PageHeader title={`New ${def.label.toLowerCase()} block`} description={def.description} breadcrumbs={crumbs} />
      <BlockEditor
        siteId={site.id}
        siteName={site.name}
        blockType={def.type}
        data={blockDefaults(def.type)}
        media={media.ok ? media.value.map((m) => ({ id: m.id, filename: m.filename })) : []}
        canEdit
      />
    </div>
  );
}
