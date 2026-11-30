import "server-only";
import type { ReactNode } from "react";
import type { BlockEntrySummary } from "@nexus-cms/blocks";
import { getMediaForUser, getReusableBlocks, listPublished, type SiteDetail } from "@nexus-cms/content";
import { renderDocument, type Document, type ResolvedImage } from "@nexus-cms/editor";
import { buildRenderOptions, collectMediaIds, collectReusableIds, resolveImageFrom } from "@/lib/render";
import { dashboardUrlFor } from "@/lib/media-url";
import { container } from "@/server/container";
import { publicSitePath } from "@/server/site";

const usesBlock = (doc: Document, type: string, reusable: Map<string, { blockType: string }>): boolean => {
  let found = false;
  const visit = (n: Document["content"][number]): void => {
    if (found) return;
    if (n.type === "block" && n.attrs?.blockType === type) found = true;
    n.content?.forEach(visit);
  };
  doc.content.forEach(visit);
  return found || [...reusable.values()].some((b) => b.blockType === type);
};

/**
 * Renders a working-copy document for a signed-in member (draft preview, revision history): media through the
 * access-checked dashboard route, reusable blocks and recent entries the user may read.
 */
export async function renderMemberDocument(input: {
  userId: string;
  site: SiteDetail;
  doc: Document;
  extraMediaIds?: Array<string | null>;
}): Promise<{ body: ReactNode; featured: (id: string | null) => ResolvedImage | null }> {
  const db = container().db;
  const { site, doc, userId } = input;
  const reusable = await getReusableBlocks(db, userId, site.id, collectReusableIds(doc));

  let recentEntries: BlockEntrySummary[] = [];
  let recentImageIds: string[] = [];
  let recent: Awaited<ReturnType<typeof listPublished>>["items"] = [];
  if (usesBlock(doc, "article_list", reusable)) {
    recent = (await listPublished(db, { orgSlug: site.organizationSlug, siteSlug: site.slug, type: "post", limit: 12 })).items;
    recentImageIds = recent.map((r) => r.featuredMediaId).filter((x): x is string => !!x);
  }

  const media = await getMediaForUser(db, userId, site.id, collectMediaIds(doc, [...(input.extraMediaIds ?? []), ...recentImageIds], reusable));
  if (recent.length) {
    const base = publicSitePath(site);
    recentEntries = recent.map((r) => {
      const img = r.featuredMediaId ? resolveImageFrom(media, dashboardUrlFor, r.featuredMediaId) : null;
      return {
        title: r.title,
        href: `${base}${r.path}`,
        summary: r.summary ?? r.description,
        date: r.publishedAt,
        image: img ? { src: img.src, alt: "", ...(img.width ? { width: img.width } : {}), ...(img.height ? { height: img.height } : {}) } : null,
      };
    });
  }

  const options = buildRenderOptions({ media, urlFor: dashboardUrlFor, reusableBlocks: reusable, recentEntries, siteName: site.name });
  return { body: renderDocument(doc, options), featured: (id) => (id ? resolveImageFrom(media, dashboardUrlFor, id) : null) };
}
