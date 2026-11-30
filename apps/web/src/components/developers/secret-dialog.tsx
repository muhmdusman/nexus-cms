"use client";

import { Alert, Button, Dialog, DialogClose, DialogContent, DialogFooter, Input } from "@nexus-cms/ui";
import { CopyButton } from "@/components/media/copy-button";

/** Shows a freshly created secret exactly once. Closing the dialog discards it from the page. */
export function SecretDialog({
  title,
  label,
  secret,
  onClose,
  children,
}: {
  title: string;
  label: string;
  secret: string | null;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Dialog open={secret !== null} onOpenChange={(o) => !o && onClose()}>
      {secret !== null ? (
        <DialogContent title={title} description="Copy it now. For your security it is not shown again.">
          <div className="grid gap-3">
            <Alert tone="warning">Store it in a secret manager or environment variable. Anyone with it can act with its permissions.</Alert>
            <div className="flex gap-2">
              <Input
                readOnly
                value={secret}
                aria-label={label}
                className="font-mono text-xs"
                onFocus={(e) => e.currentTarget.select()}
                data-testid="secret-value"
              />
              <CopyButton value={secret} />
            </div>
            {children}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button>I have copied it</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
