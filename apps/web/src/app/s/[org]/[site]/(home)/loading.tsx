import { SkeletonCard, SkeletonText } from "@nexus-cms/ui";

export default function HomeLoading() {
  return (
    <div className="nx-container py-10 sm:py-14">
      <div className="mx-auto grid max-w-3xl gap-8">
        <SkeletonText lines={2} label="Loading posts…" />
        <SkeletonCard lines={3} />
        <SkeletonCard lines={3} />
      </div>
    </div>
  );
}
