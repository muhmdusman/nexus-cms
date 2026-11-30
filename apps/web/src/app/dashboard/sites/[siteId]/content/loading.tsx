import { Skeleton, SkeletonTable } from "@nexus-cms/ui";

export default function ContentLoading() {
  return (
    <div className="grid gap-6" aria-busy="true">
      <div className="grid gap-2" aria-hidden="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="h-20 w-full rounded-lg" />
      <SkeletonTable rows={8} columns={5} label="Loading content…" />
    </div>
  );
}
