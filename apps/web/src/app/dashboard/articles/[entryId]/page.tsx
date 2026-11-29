import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { canPublishArticle, getArticle, listSiteMedia } from "@nexus-cms/content";
import { ArticleEditor } from "@/components/article-editor";
import { Alert } from "@/components/ui";
import { container } from "@/server/container";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Edit article", robots: { index: false } };

export default async function EditArticlePage({ params }: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  const user = await requireUser(`/dashboard/articles/${entryId}`);
  const c = container();
  const article = await getArticle(c.db, user.id, entryId);
  if (!article.ok) {
    if (article.error.code === "invalid_document") return <Alert kind="error">This article&apos;s content cannot be opened: {article.error.details?.[0] ?? article.error.message}</Alert>;
    notFound();
  }
  const a = article.value;
  const [media, canPublish] = await Promise.all([listSiteMedia(c.db, user.id, a.siteId, { onlyReady: true, limit: 100 }), canPublishArticle(c.db, user.id, entryId)]);
  const origin = c.config.NEXUS_APP_URL.replace(/\/$/, "");

  return (
    <div className="space-y-4">
      <Link href={`/dashboard/sites/${a.siteId}`} className="text-sm text-brand-700 hover:underline">
        &larr; Back to website
      </Link>
      <ArticleEditor article={a} media={media.ok ? media.value : []} publicBase={`${origin}/s/${a.orgSlug}/${a.siteSlug}/`} previewUrl={`/preview/${a.id}`} canPublish={canPublish} />
    </div>
  );
}
