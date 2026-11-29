import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listArticles, listMyOrganizations, listSiteMedia } from "@nexus-cms/content";
import { createArticleAction } from "@/actions/content";
import { SimpleForm } from "@/components/simple-form";
import { SiteMediaUploader } from "@/components/site-media-uploader";
import { Badge, Card } from "@/components/ui";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Website" };

export default async function SitePage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const user = await requireUser(`/dashboard/sites/${siteId}`);
  const c = container();
  const orgs = await listMyOrganizations(c.db, user.id);
  const org = orgs.find((o) => o.sites.some((s) => s.id === siteId));
  const site = org?.sites.find((s) => s.id === siteId);
  if (!org || !site) notFound();

  const [articles, media] = await Promise.all([listArticles(c.db, user.id, siteId), listSiteMedia(c.db, user.id, siteId, { limit: 60 })]);
  const publicHome = `/s/${org.slug}/${site.slug}`;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/dashboard" className="text-sm text-brand-700 hover:underline">
          &larr; All websites
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{site.name}</h1>
        <p className="text-sm text-neutral-500">
          Public address:{" "}
          <Link href={publicHome} className="text-brand-700 hover:underline" target="_blank">
            {publicHome}
          </Link>
        </p>
      </div>

      <section aria-labelledby="articles-heading" className="space-y-3">
        <h2 id="articles-heading" className="text-lg font-medium">
          Articles
        </h2>
        <Card>
          <SimpleForm action={createArticleAction} name="title" label="New article title" placeholder="My first article" submit="Create article" hidden={{ siteId }} />
        </Card>
        {articles.ok && articles.value.length > 0 ? (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white" data-testid="article-list">
            {articles.value.map((a) => (
              <li key={a.id}>
                <Link href={`/dashboard/articles/${a.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-neutral-50">
                  <span className="font-medium">{a.title}</span>
                  <span className="flex items-center gap-3 text-sm text-neutral-500">
                    <Badge tone={a.status === "published" ? "green" : "amber"}>{a.status === "published" ? "Published" : "Draft"}</Badge>
                    <time dateTime={a.updatedAt}>{new Date(a.updatedAt).toLocaleDateString("en", { dateStyle: "medium" })}</time>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">No articles yet.</p>
        )}
      </section>

      <section aria-labelledby="media-heading" className="space-y-3">
        <h2 id="media-heading" className="text-lg font-medium">
          Media library
        </h2>
        <SiteMediaUploader siteId={siteId} />
        {media.ok && media.value.length > 0 ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6" data-testid="media-grid">
            {media.value.map((m) => (
              <li key={m.id} className="overflow-hidden rounded-lg border border-neutral-200 bg-white" data-status={m.status}>
                {m.status === "READY" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/media/${m.id}/thumbnail`} alt={m.filename} className="aspect-square w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex aspect-square items-center justify-center p-2 text-center">
                    <Badge tone={m.status === "PROCESSING" ? "blue" : "red"}>{m.status.toLowerCase()}</Badge>
                  </div>
                )}
                <div className="truncate px-2 py-1 text-xs" title={m.rejectionReason ?? m.filename}>
                  {m.filename}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">No media yet.</p>
        )}
      </section>
    </div>
  );
}
