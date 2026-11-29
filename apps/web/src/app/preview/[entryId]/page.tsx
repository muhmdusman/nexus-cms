import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getArticle } from "@nexus-cms/content";
import { renderDocument } from "@nexus-cms/editor";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Preview", robots: { index: false, follow: false } };

/** Draft preview: signed-in members only, never cached, never indexed. Shows the working copy, not the published snapshot. */
export default async function PreviewPage({ params }: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  const user = await requireUser(`/preview/${entryId}`);
  const r = await getArticle(container().db, user.id, entryId);
  if (!r.ok) notFound();
  const a = r.value;
  return (
    <div>
      <div className="sticky top-0 z-10 border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900" role="status">
        Preview of the draft. Only you and your team can see this.{" "}
        <Link href={`/dashboard/articles/${a.id}`} className="font-medium underline">
          Back to editor
        </Link>
      </div>
      <article className="mx-auto max-w-3xl px-4 py-10">
        {a.featuredMediaId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/media/${a.featuredMediaId}/large`} alt="" className="mb-8 w-full rounded-lg" data-testid="preview-featured" />
        ) : null}
        <h1 className="mb-6 text-4xl font-semibold tracking-tight" data-testid="preview-title">
          {a.title}
        </h1>
        <div className="prose prose-neutral max-w-none" data-testid="preview-body">
          {renderDocument(a.document, { resolveImage: (id) => ({ src: `/api/media/${id}/large` }) })}
        </div>
      </article>
    </div>
  );
}
