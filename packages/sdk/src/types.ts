/** Response and input types of the NEXUS CMS HTTP API (`/api/v1`). They mirror `/api/v1/openapi.json`. */

export type ApiScope = "content:read" | "content:write" | "content:publish" | "media:read";

export type ErrorCode =
  | "invalid_input"
  | "invalid_document"
  | "unauthorized"
  | "forbidden"
  | "insufficient_scope"
  | "not_found"
  | "conflict"
  | "slug_taken"
  | "media_not_ready"
  | "in_use"
  | "payload_too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "internal_error";

export interface ErrorBody {
  error: { code: ErrorCode | (string & {}); message: string; details?: string[] };
}

export interface Pagination {
  total: number;
  limit: number;
  offset: number;
  page: number;
  pageCount: number;
  hasMore: boolean;
}

export interface Page<T> {
  items: T[];
  pagination: Pagination;
}

/** `limit` 1..100 (default 20) plus either `offset` or `page`. */
export interface PageParams {
  limit?: number;
  offset?: number;
  page?: number;
}

/** Editor document (ProseMirror-style JSON). `version` must be 1. */
export interface Document {
  version: 1;
  type: "doc";
  content: DocumentNode[];
}
export interface DocumentNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocumentNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

// ---------------------------------------------------------------------------- delivery

export interface NavLink {
  label: string;
  href: string;
}

export interface PublicVariant {
  variant: string;
  format: string;
  width: number | null;
  height: number | null;
  url: string;
}

export interface PublicMedia {
  id: string;
  kind: string;
  filename: string;
  mimeType: string | null;
  sizeBytes: number | null;
  alt: string | null;
  variants: PublicVariant[];
}

export interface PublicSite {
  siteId: string;
  name: string;
  organizationName: string;
  description: string;
  locale: string;
  /** Public home page URL. */
  url: string;
  logo: PublicMedia | null;
  navigation: NavLink[];
  footer: { text: string; links: NavLink[] };
  theme: { key: string };
  postsPerPage: number;
  seo: {
    titleTemplate: string;
    defaultDescription: string;
    defaultOgImage: PublicMedia | null;
    noindex: boolean;
    organizationName: string;
    sameAs: string[];
  };
}

export interface PublicListEntry {
  entryId: string;
  typeKey: string;
  title: string;
  slug: string;
  path: string;
  url: string;
  summary: string | null;
  description: string | null;
  featuredMediaId: string | null;
  publishedAt: string;
  updatedAt: string;
}

export interface PublicSeo {
  seoTitle: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsIndex: boolean;
  robotsFollow: boolean;
  ogImageMediaId: string | null;
}

export interface PublicEntry {
  entryId: string;
  typeKey: string;
  typeName: string;
  title: string;
  slug: string;
  path: string;
  url: string;
  summary: string | null;
  fields: Record<string, unknown>;
  /** Relation key -> ids of published related entries (see `related`). */
  relations: Record<string, string[]>;
  featuredMediaId: string | null;
  seo: PublicSeo;
  publishedAt: string;
  updatedAt: string;
  document: Document | null;
  /** Rendered body HTML. Absent when requested with `html: false`; null for types without a body. */
  html?: string | null;
}

export interface RelatedSummary {
  entryId: string;
  typeKey: string;
  title: string;
  path: string;
  url: string;
}

export interface PublicEntryResponse {
  entry: PublicEntry;
  related: Record<string, RelatedSummary>;
  media: Record<string, PublicMedia>;
}

export interface RedirectResponse {
  redirect: { destination: string; status: 301 | 302 | 307 | 308 };
}

export type PublicEntryResult = PublicEntryResponse | RedirectResponse;

export interface PublishedListParams extends PageParams {
  type?: string;
  /** Relation field key; requires `target`. */
  relation?: string;
  /** Entry id the relation must contain; requires `relation`. */
  target?: string;
}

// ---------------------------------------------------------------------------- management

export type EntryStatus = "draft" | "scheduled" | "published" | "archived";
export type ReviewStatus = "none" | "pending" | "changes_requested";

export interface EntryListItem {
  id: string;
  typeKey: string;
  typeName: string;
  title: string;
  slug: string;
  path: string;
  status: EntryStatus;
  reviewStatus: ReviewStatus;
  updatedAt: string;
  publishedAt: string | null;
  scheduledFor: string | null;
  author: { id: string; email: string; name: string | null } | null;
  hasUnpublishedChanges: boolean;
}

export interface Seo {
  seoTitle: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsIndex: boolean;
  robotsFollow: boolean;
  ogImageMediaId: string | null;
  focusKeyword: string | null;
}

export interface Entry extends EntryListItem {
  siteId: string;
  /** Organization and site slugs, for delivery calls: `client.site(entry.orgSlug, entry.siteSlug)`. */
  orgSlug: string;
  siteSlug: string;
  summary: string | null;
  /** Null for content types without a body. */
  document: Document | null;
  fields: Record<string, unknown>;
  relations: Record<string, { id: string; title: string; typeKey: string; status: string }[]>;
  featuredMediaId: string | null;
  seo: Seo;
  reviewNote: string | null;
  unpublishAt: string | null;
  versionCount: number;
  canEdit: boolean;
  canPublish: boolean;
}

export interface EntryListParams extends PageParams {
  type?: string;
  status?: "active" | "draft" | "published" | "scheduled" | "archived" | "review" | "all";
  q?: string;
  sort?: "updated" | "created" | "title" | "published";
  dir?: "asc" | "desc";
}

export interface CreateEntryInput {
  typeKey: string;
  title: string;
  slug?: string;
  summary?: string;
  document?: Document;
  fields?: Record<string, unknown>;
}

export interface UpdateEntryInput {
  title?: string;
  slug?: string;
  summary?: string | null;
  document?: Document;
  /** Merged into the current fields. */
  fields?: Record<string, unknown>;
  /** Each key replaces that relation (list of entry ids). */
  relations?: Record<string, string[]>;
  featuredMediaId?: string | null;
  /** Merged into the current SEO fields. */
  seo?: Partial<Seo>;
  /** The `updatedAt` you read: the update fails with 409 `conflict` if the entry changed since. */
  baseUpdatedAt?: string;
}

export interface PublishResult {
  versionId: string;
  path: string;
  entry: Entry;
}

export interface FieldDefinition {
  key: string;
  label: string;
  type: "text" | "textarea" | "number" | "boolean" | "date" | "select" | "url" | "media" | "reference";
  required?: boolean;
  hint?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  options?: string[];
  to?: string;
  multiple?: boolean;
}

export interface ContentType {
  id: string;
  key: string;
  name: string;
  description: string | null;
  urlPrefix: string;
  hasBody: boolean;
  isBuiltin: boolean;
  sortOrder: number;
  fields: FieldDefinition[];
  entryCount: number;
}

export interface MediaItem {
  id: string;
  kind: "image" | "video" | "document" | "other";
  status: string;
  filename: string;
  title: string | null;
  altText: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  rejectionReason: string | null;
  isPublic: boolean;
  createdAt: string;
}

export interface MediaListParams extends PageParams {
  q?: string;
  kind?: "image" | "video" | "document";
  status?: "ready" | "processing" | "failed";
}
