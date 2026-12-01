import { Skeleton, SkeletonContainer, SkeletonForm, SkeletonTable } from "@nexus-cms/ui";

export default function ProfileLoading() {
  return (
    <SkeletonContainer label="Loading your profile" className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-48" />
      </div>
      <SkeletonForm fields={1} />
      <SkeletonForm fields={3} />
      <SkeletonTable rows={3} columns={3} />
    </SkeletonContainer>
  );
}
