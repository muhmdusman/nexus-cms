import { isAbsoluteHttpUrl } from "./core.ts";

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
    twitter: {
      card: images.length ? "summary_large_image" : "summary",
      title,
      ...(description ? { description } : {}),
      ...(images.length ? { images: images.map((i) => i.url) } : {}),
    },
  };
}
