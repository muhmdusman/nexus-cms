"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { Alert, Button, ConfirmDialog } from "@nexus-cms/ui";
import { restoreRevisionAction } from "@/actions/editor";
import { clearBackups } from "./draft-backup";

/** Makes a revision the working copy again (the current state is checkpointed first) and returns to the editor. */
export function RestoreRevisionButton({
  entryId,
  revisionId,
  revisionNumber,
  disabled,
}: {
  entryId: string;
  revisionId: string;
  revisionNumber: number;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <ConfirmDialog
        trigger={
          <Button size="sm" disabled={disabled === true} data-testid="restore-revision">
            <RotateCcw className="size-4" aria-hidden /> Restore revision {revisionNumber}
          </Button>
        }
        title={`Restore revision ${revisionNumber}?`}
        description="The title, summary, fields and body of this revision become the working copy. The current state is saved as a new revision first, so nothing is lost. Published pages do not change until you publish."
        confirmLabel="Restore"
        tone="primary"
        onConfirm={async () => {
          const r = await restoreRevisionAction(entryId, revisionId);
          if (!r.ok) {
            setError(r.message);
            return;
          }
          try {
            clearBackups(window.localStorage, entryId);
          } catch {
            // Storage unavailable.
          }
          router.push(`/dashboard/entries/${entryId}`);
        }}
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
