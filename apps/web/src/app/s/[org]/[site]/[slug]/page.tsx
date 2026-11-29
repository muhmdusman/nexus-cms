import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPublicImages, getPublishedArticle, type PublishedArticle } from "@nexus-cms/content";
import { extractAssetIds, renderDocument } from "@nexus-cms/editor";
import { blogPostingJsonLd, breadcrumbListJsonLd, buildPageMetadata, serializeJsonLd } from "@nexus-cms/seo";
import { container } from "@/server/container";
import { largestWebp, makeImageResolver } from "@/lib/images";

export const dynamic = "force-dynamic";

type Params = { org: string; site: string; slug: string };

// Metadata and the page share one lookup per request.
const load = cache(async (org: string, site: string, slug: string) => {
  const c = container();
  const article = await getPublishedArticle(c.db, { orgSlug: org, siteSlug: site, slug });
  if (!article) return null;
  const featured = article.featuredMediaId;
  const og = article.seo.og_image_media_id ?? featured;
  const assetIds = [...new Set([...extractAssetIds(article.document), ...(featured ? [featured] : []), ...(og ? [og] : [])])];
  const variants = await getPublicImages(c.db, assetIds);
  return { article, variants, c };
});

function pageUrl(base: string, p: Params): string {
  return `${base.replace(/\/$/, "")}/s/${p.org}/${p.site}/${p.slug}`;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const p = await params;
  const data = await load(p.org, p.site, p.slug);
  if (!data) return { title: "Not found", robots: { index: false } };
  const { article, variants, c } = data;
  const ogId = article.seo.og_image_media_id ?? article.featuredMediaId;
  const ogVariant = ogId ? largestWebp(variants.get(ogId)) : null;
  const m = buildPageMetadata({
    title: article.title,
    seoTitle: article.seo.seo_title,
    metaDescription: article.seo.meta_description,
    canonicalUrl: article.seo.canonical_url,
    pageUrl: pageUrl(c.config.NEXUS_APP_URL, p),
    siteName: article.siteName,
    robotsIndex: article.seo.robots_index,
    robotsFollow: article.seo.robots_follow,
    imageUrl: ogVariant ? c.delivery.publicUrl(ogVariant.storageKey) : null,
    publishedTime: article.publishedAt,
    modifiedTime: article.updatedAt,
  });
  return {
    title: { absolute: m.title },
    ...(m.description ? { description: m.description } : {}),
    alternates: { canonical: m.canonical },
    robots: m.robots,
    openGraph: m.openGraph as Metadata["openGraph"],
    twitter: m.twitter as Metadata["twitter"],
  };
}

export default async function PublishedArticlePage({ params }: { params: Promise<Params> }) {
  const p = await params;
  const data = await load(p.org, p.site, p.slug);
  if (!data) notFound();
  const { article, variants, c } = data;
  const urlFor = (key: string) => c.delivery.publicUrl(key);
  const resolveImage = makeImageResolver(variants, urlFor);
  const hero = article.featuredMediaId ? resolveImage(article.featuredMediaId) : null;
  const url = pageUrl(c.config.NEXUS_APP_URL, p);
  const origin = c.config.NEXUS_APP_URL.replace(/\/$/, "");
  const ogId = article.seo.og_image_media_id ?? article.featuredMediaId;
  const ogVariant = ogId ? largestWebp(variants.get(ogId)) : null;

  const jsonLd = [
    blogPostingJsonLd({
      headline: article.title.slice(0, 110),
      description: article.seo.meta_description ?? undefined,
      url: article.seo.canonical_url || url,
      imageUrls: ogVariant ? [urlFor(ogVariant.storageKey)] : [],
      datePublished: article.publishedAt,
      dateModified: article.updatedAt,
      publisherName: article.siteName,
    }),
    breadcrumbListJsonLd([
      { name: article.siteName, url: `${origin}/s/${p.org}/${p.site}` },
      { name: article.title, url },
    ]),
  ];

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-neutral-200">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
          <Link href={`/s/${p.org}/${p.site}`} className="font-semibold tracking-tight">
            {article.siteName}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10">
        <article>
          <header className="mb-8">
            <h1 className="text-4xl font-semibold tracking-tight" data-testid="article-title">
              {article.title}
            </h1>
            <p className="mt-3 text-sm text-neutral-500">
              <time dateTime={article.publishedAt}>{new Date(article.publishedAt).toLocaleDateString("en", { dateStyle: "long" })}</time>
            </p>
          </header>
          {hero ? <ArticleHero image={hero} /> : null}
          <div className="prose prose-neutral max-w-none" data-testid="article-body">
            {renderDocument(article.document, { resolveImage })}
          </div>
        </article>
      </main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
    </div>
  );
}

function ArticleHero({ image }: { image: NonNullable<ReturnType<ReturnType<typeof makeImageResolver>>> }) {
  return (
    <picture>
      {image.sources?.map((s) => (
        <source key={s.type} type={s.type} srcSet={s.srcSet} sizes="(min-width: 768px) 720px, 100vw" />
      ))}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.src} alt="" width={image.width} height={image.height} className="mb-8 h-auto w-full rounded-lg" data-testid="article-hero" fetchPriority="high" />
    </picture>
  );
}

export type { PublishedArticle };
