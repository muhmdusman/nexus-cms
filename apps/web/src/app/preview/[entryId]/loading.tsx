import { SkeletonArticle } from "@nexus-cms/ui";

export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <SkeletonArticle label="Loading the preview…" />
    </div>
  );
}
