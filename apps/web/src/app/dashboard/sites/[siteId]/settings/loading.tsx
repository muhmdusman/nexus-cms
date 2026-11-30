import { Skeleton, SkeletonForm } from "@nexus-cms/ui";

export default function SettingsLoading() {
  return (
    <div className="grid gap-8">
      <div className="grid gap-2" aria-hidden="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <SkeletonForm fields={5} label="Loading settings…" />
    </div>
  );
}
