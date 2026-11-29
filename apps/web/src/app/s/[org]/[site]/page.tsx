import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPublicImages, listPublishedArticles } from "@nexus-cms/content";
import { buildPageMetadata } from "@nexus-cms/seo";
import { container } from "@/server/container";
import { makeImageResolver } from "@/lib/images";

export const dynamic = "force-dynamic";

type Params = { org: string; site: string };
const load = cache((org: string, site: string) => listPublishedArticles(container().db, { orgSlug: org, siteSlug: site, limit: 50 }));

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const p = await params;
  const data = await load(p.org, p.site);
  if (!data) return { title: "Not found", robots: { index: false } };
  const m = buildPageMetadata({ title: data.siteName, pageUrl: `${container().config.NEXUS_APP_URL.replace(/\/$/, "")}/s/${p.org}/${p.site}`, siteName: data.siteName, type: "website" });
  return { title: { absolute: m.title }, alternates: { canonical: m.canonical } };
}

export default async function SiteHomePage({ params }: { params: Promise<Params> }) {
  const p = await params;
  const data = await load(p.org, p.site);
  if (!data) notFound();
  const c = container();
  const featuredIds = [...new Set(data.items.map((i) => i.featuredMediaId).filter((x): x is string => !!x))];
  const variants = await getPublicImages(c.db, featuredIds);
  const resolve = makeImageResolver(variants, (k) => c.delivery.publicUrl(k));

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-neutral-200">
        <div className="mx-auto max-w-3xl px-4 py-4 font-semibold tracking-tight">{data.siteName}</div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="mb-8 text-3xl font-semibold tracking-tight">Latest articles</h1>
        {data.items.length === 0 ? (
          <p className="text-neutral-500">Nothing published yet.</p>
        ) : (
          <ul className="space-y-8">
            {data.items.map((i) => {
              const img = i.featuredMediaId ? resolve(i.featuredMediaId) : null;
              return (
                <li key={i.entryId}>
                  <Link href={`/s/${p.org}/${p.site}/${i.slug}`} className="group block">
                    {img ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={img.src} alt="" width={img.width} height={img.height} className="mb-3 h-auto w-full rounded-lg" loading="lazy" />
                    ) : null}
                    <h2 className="text-xl font-semibold group-hover:underline">{i.title}</h2>
                    {i.description ? <p className="mt-1 text-neutral-600">{i.description}</p> : null}
                    <time className="mt-1 block text-sm text-neutral-500" dateTime={i.publishedAt}>
                      {new Date(i.publishedAt).toLocaleDateString("en", { dateStyle: "long" })}
                    </time>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
