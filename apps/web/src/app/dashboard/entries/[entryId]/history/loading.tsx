import { SkeletonContainer, SkeletonTable, SkeletonText } from "@nexus-cms/ui";

export default function Loading() {
  return (
    <SkeletonContainer label="Loading the history…">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <SkeletonTable rows={8} columns={2} />
        <SkeletonText lines={12} />
      </div>
    </SkeletonContainer>
  );
}
