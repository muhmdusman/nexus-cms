import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMediaForUser } from "@nexus-cms/content";
import { extractAssetIds } from "@nexus-cms/editor";
import { Alert, buttonVariants } from "@nexus-cms/ui";
import type { MediaBrief } from "@/actions/editor";
import { EntryEditor } from "@/components/editor/entry-editor";
import { container } from "@/server/container";
import { loadEntry } from "@/server/entry";
import { loadSite, publicSitePath } from "@/server/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edit entry", robots: { index: false, follow: false } };

export default async function EntryEditorPage({ params }: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  const { user, result: r } = await loadEntry(entryId, `/dashboard/entries/${entryId}`);
  const c = container();
  if (!r.ok) {
    if (r.error.code === "invalid_document") {
      return (
        <div className="grid max-w-2xl gap-4">
          <Alert tone="danger" title="This entry cannot be opened">
            Its stored content is not valid for this version of NEXUS: {r.error.details?.[0] ?? r.error.message}. Restore an earlier revision to continue
            editing.
          </Alert>
          <Link href={`/dashboard/entries/${entryId}/history`} className={buttonVariants("secondary", "md", "justify-self-start")}>
            Open the history
          </Link>
        </div>
      );
    }
    notFound();
  }
  const entry = r.value;
  // The entry's content type (getContentType) is part of EntryDetail (`entry.type`), so it is not loaded twice.
  const { site } = await loadSite(entry.siteId, `/dashboard/entries/${entryId}`);

  const ids = [...extractAssetIds(entry.document)];
  const media = ids.length ? await getMediaForUser(c.db, user.id, entry.siteId, ids) : new Map();
  const initialMedia: Record<string, MediaBrief> = {};
  for (const [id, m] of media) initialMedia[id] = { kind: m.kind, filename: m.filename, alt: m.alt, mimeType: m.mimeType, sizeBytes: m.sizeBytes };

  const origin = c.config.NEXUS_APP_URL.replace(/\/+$/, "");
  return (
    <EntryEditor
      entry={entry}
      siteName={site.name}
      publicBase={`${origin}${publicSitePath(site)}`}
      siteHost={new URL(origin).host}
      initialMedia={initialMedia}
    />
  );
}
