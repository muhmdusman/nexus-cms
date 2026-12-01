"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button, EmptyState, buttonVariants } from "@nexus-cms/ui";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto max-w-xl py-10" data-testid="dashboard-error">
      <EmptyState
        icon={<TriangleAlert />}
        headingLevel={2}
        title="Something went wrong"
        description={
          <>
            This page could not be loaded. Try again; if the problem continues, contact your administrator
            {error.digest ? (
              <>
                {" "}
                and mention reference <code className="rounded bg-muted px-1 py-0.5 text-xs">{error.digest}</code>
              </>
            ) : null}
            .
          </>
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => reset()}>Try again</Button>
            <Link href="/dashboard" className={buttonVariants("secondary")}>
              Back to dashboard
            </Link>
          </div>
        }
      />
    </div>
  );
}
