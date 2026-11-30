import { Skeleton, SkeletonText } from "@nexus-cms/ui";

export default function ActivityLoading() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-2" aria-hidden="true">
        <Skeleton className="h-8 w-36" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <SkeletonText lines={10} label="Loading activity…" />
    </div>
  );
}
