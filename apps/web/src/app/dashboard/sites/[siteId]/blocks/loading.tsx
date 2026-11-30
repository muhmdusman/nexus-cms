import { Skeleton, SkeletonTable } from "@nexus-cms/ui";

export default function BlocksLoading() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-2" aria-hidden="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <SkeletonTable rows={5} columns={4} label="Loading blocks…" />
    </div>
  );
}
