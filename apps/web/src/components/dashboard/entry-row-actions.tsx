"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, Copy, MoreHorizontal, PenLine, RotateCcw, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, buttonVariants } from "@nexus-cms/ui";
import { archiveEntryAction, deleteEntryAction, duplicateEntryAction, restoreEntryAction } from "@/actions/content";
import { useAction } from "./use-action";

/**
 * Per-row actions in the content list. Archiving is reversible (no confirmation); permanent deletion is only
 * offered for archived entries (the service requires it) and asks first. Permissions are enforced by the services.
 */
export function EntryRowActions({ entryId, title, status }: { entryId: string; title: string; status: string }) {
  const router = useRouter();
  const { pending, run } = useAction();
  const name = title || "Untitled";

  return (
    <div className="flex items-center justify-end gap-1">
      <Link href={`/dashboard/entries/${entryId}`} className={buttonVariants("ghost", "sm")} aria-label={`Edit ${name}`}>
        <PenLine aria-hidden="true" />
        <span className="hidden sm:inline">Edit</span>
      </Link>
      {status === "archived" ? (
        <ConfirmDialog
          trigger={
            <Button variant="ghost" size="icon" aria-label={`Delete ${name} permanently`} disabled={pending}>
              <Trash2 aria-hidden="true" className="text-danger" />
            </Button>
          }
          title={`Delete "${name}" permanently?`}
          description="The entry, its revisions, published versions and SEO data are removed. This cannot be undone."
          confirmLabel="Delete permanently"
          onConfirm={async () => {
            await run(() => deleteEntryAction(entryId), { success: "Entry deleted" });
          }}
        />
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`More actions for ${name}`} loading={pending} data-testid="entry-actions">
            {pending ? null : <MoreHorizontal aria-hidden="true" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onSelect={() =>
              void run(() => duplicateEntryAction(entryId), {
                success: "Copy created",
                onSuccess: (v) => router.push(`/dashboard/entries/${v.id}`),
                refresh: false,
              })
            }
          >
            <Copy aria-hidden="true" />
            Duplicate
          </DropdownMenuItem>
          {status === "archived" ? (
            <DropdownMenuItem onSelect={() => void run(() => restoreEntryAction(entryId), { success: "Restored as draft" })}>
              <RotateCcw aria-hidden="true" />
              Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => void run(() => archiveEntryAction(entryId), { success: "Entry archived. It is no longer public." })}>
              <Archive aria-hidden="true" />
              Archive
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
