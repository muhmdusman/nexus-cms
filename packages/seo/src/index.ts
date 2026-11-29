/**
 * @nexus-cms/seo: framework-independent SEO helpers. Pure functions: data in, plain objects out.
 * No dependency on the database, the auth layer or Next.js.
 */

export interface PageSeoInput {
  title: string;
  seoTitle?: string | null | undefined;
  metaDescription?: string | null | undefined;
  canonicalUrl?: string | null | undefined;
  /** Absolute URL of this page when no canonical override is set. */
  pageUrl: string;
  siteName: string;
  robotsIndex?: boolean | null | undefined;
  robotsFollow?: boolean | null | undefined;
  imageUrl?: string | null | undefined;
  imageAlt?: string | null | undefined;
  type?: "article" | "website";
  publishedTime?: string | undefined;
  modifiedTime?: string | undefined;
}

export interface PageMetadata {
  title: string;
  description: string | undefined;
  canonical: string;
  robots: { index: boolean; follow: boolean };
  openGraph: Record<string, unknown>;
  twitter: Record<string, unknown>;
}

const trimTo = (v: string, n: number): string => (v.length <= n ? v : `${v.slice(0, n - 1).trimEnd()}\u2026`);

/** True for absolute http(s) URLs only. Anything else cannot be a canonical or an image URL. */
export function isAbsoluteHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Page metadata with sane fallbacks: SEO title falls back to the page title, canonical to the page URL. */
export function buildPageMetadata(input: PageSeoInput): PageMetadata {
  const title = (input.seoTitle?.trim() || input.title).trim();
  const description = input.metaDescription?.trim() ? trimTo(input.metaDescription.trim(), 300) : undefined;
  const canonical = isAbsoluteHttpUrl(input.canonicalUrl) ? input.canonicalUrl : input.pageUrl;
  const images = isAbsoluteHttpUrl(input.imageUrl) ? [{ url: input.imageUrl, ...(input.imageAlt ? { alt: input.imageAlt } : {}) }] : [];
  return {
    title,
    description,
    canonical,
    robots: { index: input.robotsIndex ?? true, follow: input.robotsFollow ?? true },
    openGraph: {
      type: input.type ?? "article",
      title,
      ...(description ? { description } : {}),
      url: canonical,
      siteName: input.siteName,
      ...(images.length ? { images } : {}),
      ...(input.publishedTime ? { publishedTime: input.publishedTime } : {}),
      ...(input.modifiedTime ? { modifiedTime: input.modifiedTime } : {}),
    },
    twitter: { card: images.length ? "summary_large_image" : "summary", title, ...(description ? { description } : {}), ...(images.length ? { images: images.map((i) => i.url) } : {}) },
  };
}

export interface BlogPostingInput {
  headline: string;
  description?: string | undefined;
  url: string;
  imageUrls?: string[];
  datePublished: string;
  dateModified?: string | undefined;
  authorName?: string | undefined;
  publisherName: string;
}

export type JsonLd = Record<string, unknown>;

export class InvalidStructuredDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidStructuredDataError";
  }
}

/**
 * schema.org BlogPosting. Throws rather than emitting incomplete or misleading data: Google requires a
 * headline and a valid publish date, and an invalid URL would make the markup meaningless.
 */
export function blogPostingJsonLd(input: BlogPostingInput): JsonLd {
  const headline = input.headline.trim();
  if (headline === "") throw new InvalidStructuredDataError("BlogPosting needs a headline");
  if (headline.length > 110) throw new InvalidStructuredDataError("BlogPosting headline should be at most 110 characters");
  if (!isAbsoluteHttpUrl(input.url)) throw new InvalidStructuredDataError("BlogPosting url must be an absolute http(s) URL");
  if (Number.isNaN(Date.parse(input.datePublished))) throw new InvalidStructuredDataError("datePublished must be an ISO 8601 date");
  if (input.dateModified !== undefined && Number.isNaN(Date.parse(input.dateModified))) throw new InvalidStructuredDataError("dateModified must be an ISO 8601 date");
  const images = (input.imageUrls ?? []).filter(isAbsoluteHttpUrl);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    mainEntityOfPage: { "@type": "WebPage", "@id": input.url },
    url: input.url,
    ...(images.length ? { image: images } : {}),
    datePublished: new Date(input.datePublished).toISOString(),
    dateModified: new Date(input.dateModified ?? input.datePublished).toISOString(),
    ...(input.authorName?.trim() ? { author: { "@type": "Person", name: input.authorName.trim() } } : {}),
    publisher: { "@type": "Organization", name: input.publisherName },
  };
}

export function breadcrumbListJsonLd(items: Array<{ name: string; url: string }>): JsonLd {
  if (items.length === 0) throw new InvalidStructuredDataError("BreadcrumbList needs at least one item");
  for (const i of items) {
    if (i.name.trim() === "" || !isAbsoluteHttpUrl(i.url)) throw new InvalidStructuredDataError("every breadcrumb needs a name and an absolute URL");
  }
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((i, idx) => ({ "@type": "ListItem", position: idx + 1, name: i.name, item: i.url })),
  };
}

/**
 * Serializes JSON-LD for an inline <script type="application/ld+json">. Content inside a script element is not
 * HTML-escaped, so `<`, `>`, `&` and the JS line separators are written as unicode escapes. This stops a value
 * such as "</script><script>..." from closing the element.
 */
export function serializeJsonLd(data: JsonLd | JsonLd[]): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
}

/** XML sitemap with escaped URLs. Splitting into an index is the caller's job above 50,000 entries. */
export function buildSitemapXml(entries: SitemapEntry[]): string {
  if (entries.length > 50_000) throw new InvalidStructuredDataError("a sitemap file can hold at most 50,000 URLs; split it with a sitemap index");
  const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  const rows = entries
    .filter((e) => isAbsoluteHttpUrl(e.loc))
    .map((e) => `  <url><loc>${esc(e.loc)}</loc>${e.lastmod && !Number.isNaN(Date.parse(e.lastmod)) ? `<lastmod>${new Date(e.lastmod).toISOString()}</lastmod>` : ""}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

export function buildRobotsTxt(options: { sitemapUrl?: string; disallow?: string[] }): string {
  const lines = ["User-agent: *", ...(options.disallow ?? []).map((p) => `Disallow: ${p}`)];
  if (!options.disallow?.length) lines.push("Allow: /");
  if (options.sitemapUrl && isAbsoluteHttpUrl(options.sitemapUrl)) lines.push("", `Sitemap: ${options.sitemapUrl}`);
  return `${lines.join("\n")}\n`;
}
