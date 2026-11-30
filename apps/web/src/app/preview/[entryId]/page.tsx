import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@nexus-cms/ui";
import { renderMemberDocument } from "@/components/editor/render-document";
import { container } from "@/server/container";
import { loadEntry } from "@/server/entry";
import { loadSite } from "@/server/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Preview", robots: { index: false, follow: false, nocache: true } };

const STATUS_LABEL = { draft: "Draft", scheduled: "Scheduled", published: "Published", archived: "Archived" } as const;

/** Draft preview: signed-in members only, never cached, never indexed. Shows the working copy, not the published snapshot. */
export default async function PreviewPage({ params }: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  const { user, result: r } = await loadEntry(entryId, `/preview/${entryId}`);
  if (!r.ok) notFound();
  const e = r.value;
  const { site } = await loadSite(e.siteId, `/preview/${entryId}`);
  const { body, featured } = await renderMemberDocument({ userId: user.id, site, doc: e.document, extraMediaIds: [e.featuredMediaId] });
  const hero = featured(e.featuredMediaId);
  const webp = hero?.sources?.find((s) => s.type === "image/webp");

  return (
    <div className="min-h-screen bg-bg text-fg">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-warning/40 bg-surface px-4 py-2 text-center text-sm" role="status" data-testid="preview-banner">
        <Badge tone="warning">Preview</Badge>
        <span>
          Working copy of this {e.type.name.toLowerCase().replace(/s$/, "")} ({STATUS_LABEL[e.status]}
          {e.status === "published" && e.hasUnpublishedChanges ? ", with unpublished changes" : ""}). Only members of {site.name} can see this page.
        </span>
        <Link href={`/dashboard/entries/${e.id}`} className="font-medium text-primary underline">
          Back to editor
        </Link>
      </div>
      <article className="mx-auto max-w-3xl px-4 py-10">
        {hero ? (
          // eslint-disable-next-line @next/next/no-img-element -- member-only, access-checked route
          <img
            src={hero.src}
            {...(webp ? { srcSet: webp.srcSet, sizes: webp.sizes ?? "100vw" } : {})}
            {...(hero.width ? { width: hero.width } : {})}
            {...(hero.height ? { height: hero.height } : {})}
            alt=""
            className="mb-8 h-auto w-full rounded-lg"
            data-testid="preview-featured"
          />
        ) : null}
        <h1 className="mb-4 text-4xl font-semibold tracking-tight" data-testid="preview-title">
          {e.title}
        </h1>
        {e.summary ? <p className="mb-6 text-lg text-muted-fg">{e.summary}</p> : null}
        {e.type.hasBody ? (
          <div className="prose dark:prose-invert max-w-none" data-testid="preview-body">
            {body}
          </div>
        ) : (
          <div data-testid="preview-body" />
        )}
      </article>
    </div>
  );
}
