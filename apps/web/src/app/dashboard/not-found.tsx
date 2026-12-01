import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState, buttonVariants } from "@nexus-cms/ui";

export default function DashboardNotFound() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <EmptyState
        icon={<SearchX />}
        title="Not found"
        description="This page does not exist, or you do not have access to it."
        action={
          <Link href="/dashboard" className={buttonVariants("primary")}>
            Back to dashboard
          </Link>
        }
      />
    </div>
  );
}
