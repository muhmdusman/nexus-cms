"use client";

import { Plus } from "lucide-react";
import { Button, Dialog, DialogContent, DialogTrigger, type ButtonProps } from "@nexus-cms/ui";
import { CreateEntryForm } from "./create-forms";

/** "New {type}" button opening a dialog that asks for the title, creates the entry and opens the editor. */
export function NewEntryDialog({
  siteId,
  typeKey,
  typeLabel,
  variant = "primary",
  size = "md",
}: {
  siteId: string;
  typeKey: string;
  typeLabel: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}) {
  const lower = typeLabel.toLowerCase();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant={variant} size={size} data-testid={`new-entry-${typeKey}`}>
          <Plus aria-hidden="true" />
          New {lower}
        </Button>
      </DialogTrigger>
      <DialogContent title={`New ${lower}`} description="Give it a title. You can change it and the address later in the editor.">
        <CreateEntryForm siteId={siteId} typeKey={typeKey} label="Title" submit={`Create ${lower}`} autoFocus />
      </DialogContent>
    </Dialog>
  );
}
