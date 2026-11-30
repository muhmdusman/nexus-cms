import { notFound } from "next/navigation";
import { loadEntry } from "@/server/entry";

/** Access check above the loading boundary: unknown or foreign entries return HTTP 404. */
export default async function EntryLayout({ children, params }: { children: React.ReactNode; params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  const { result } = await loadEntry(entryId, `/dashboard/entries/${entryId}`);
  if (!result.ok && result.error.code !== "invalid_document") notFound();
  return children;
}
