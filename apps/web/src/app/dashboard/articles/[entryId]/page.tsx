import { redirect } from "next/navigation";

/** The article editor became the entry editor for every content type. Old links keep working. */
export default async function LegacyArticleEditor({ params }: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  redirect(`/dashboard/entries/${encodeURIComponent(entryId)}`);
}
