import { SkeletonArticle } from "@nexus-cms/ui";

export default function EntryLoading() {
  return (
    <div className="nx-container py-10 sm:py-14">
      <div className="mx-auto max-w-3xl">
        <SkeletonArticle label="Loading page…" />
      </div>
    </div>
  );
}
