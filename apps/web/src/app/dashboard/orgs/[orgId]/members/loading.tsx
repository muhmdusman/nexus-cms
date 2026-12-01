import { Skeleton, SkeletonContainer, SkeletonForm, SkeletonTable } from "@nexus-cms/ui";

export default function MembersLoading() {
  return (
    <SkeletonContainer label="Loading members" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-72 max-w-full" />
      </div>
      <SkeletonForm fields={2} />
      <SkeletonTable rows={4} columns={3} />
    </SkeletonContainer>
  );
}
