import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getSite, type SiteDetail } from "@nexus-cms/content";
import type { AuthUser } from "@nexus-cms/core";
import { container } from "./container";
import { requireUser } from "./session";

/**
 * Loads a site the signed-in user can read, or renders 404. Cached per request so the site layout and the page
 * share one query. Authorization is decided by the database (RLS); `canManage`/`canDelete` only drive the UI.
 */
export const loadSite = cache(async (siteId: string, next?: string): Promise<{ user: AuthUser; site: SiteDetail }> => {
  const user = await requireUser(next ?? `/dashboard/sites/${siteId}`);
  const r = await getSite(container().db, user.id, siteId);
  if (!r.ok) notFound();
  return { user, site: r.value };
});

/** Public path of a site's home page. */
export const publicSitePath = (site: Pick<SiteDetail, "organizationSlug" | "slug">): string => `/s/${site.organizationSlug}/${site.slug}`;
