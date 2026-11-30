import { Skeleton, SkeletonCard, SkeletonTable } from "@nexus-cms/ui";

export default function SeoLoading() {
  return (
    <div className="grid gap-8">
      <div className="grid gap-2" aria-hidden="true">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <SkeletonTable rows={5} columns={5} label="Loading redirects…" />
      <SkeletonCard lines={6} />
    </div>
  );
}
