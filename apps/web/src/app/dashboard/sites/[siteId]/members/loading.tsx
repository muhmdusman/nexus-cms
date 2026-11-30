import { Skeleton, SkeletonContainer, SkeletonTable } from "@nexus-cms/ui";

export default function SiteMembersLoading() {
  return (
    <SkeletonContainer label="Loading site members" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-56" />
      </div>
      <SkeletonTable rows={4} columns={3} />
    </SkeletonContainer>
  );
}
