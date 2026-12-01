import { Skeleton, SkeletonCard, SkeletonContainer, SkeletonTable } from "@nexus-cms/ui";

export default function DevelopersLoading() {
  return (
    <SkeletonContainer label="Loading developer settings" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-48" />
      </div>
      <SkeletonCard lines={2} />
      <SkeletonTable rows={3} columns={6} />
      <SkeletonTable rows={3} columns={5} />
    </SkeletonContainer>
  );
}
