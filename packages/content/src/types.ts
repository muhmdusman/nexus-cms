import type { Document } from "@nexus-cms/editor";

export type ContentErrorCode = "invalid_input" | "forbidden" | "not_found" | "conflict" | "slug_taken" | "media_not_ready" | "invalid_document";

export interface ContentError {
  code: ContentErrorCode;
  message: string;
  details?: string[];
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  sites: SiteSummary[];
}

export interface SiteSummary {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
}

export interface ArticleSummary {
  id: string;
  title: string;
  slug: string;
  status: string;
  updatedAt: string;
  publishedAt: string | null;
}

export interface SeoFields {
  seoTitle: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsIndex: boolean;
  robotsFollow: boolean;
  ogImageMediaId: string | null;
  focusKeyword: string | null;
}

export interface ArticleDetail extends ArticleSummary {
  siteId: string;
  organizationId: string;
  orgSlug: string;
  siteSlug: string;
  document: Document;
  seo: SeoFields;
  featuredMediaId: string | null;
  hasUnpublishedChanges: boolean;
}

export interface PublishedArticle {
  entryId: string;
  siteName: string;
  title: string;
  slug: string;
  document: Document;
  seo: Partial<{
    seo_title: string | null;
    meta_description: string | null;
    canonical_url: string | null;
    robots_index: boolean;
    robots_follow: boolean;
    og_image_media_id: string | null;
  }>;
  featuredMediaId: string | null;
  publishedAt: string;
  updatedAt: string;
}

export interface PublishedListItem {
  entryId: string;
  title: string;
  slug: string;
  description: string | null;
  featuredMediaId: string | null;
  publishedAt: string;
}
