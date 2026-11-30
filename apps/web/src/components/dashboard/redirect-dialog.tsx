"use client";

import { useState } from "react";
import { PenLine, Plus } from "lucide-react";
import { Alert, Button, Dialog, DialogClose, DialogContent, DialogFooter, DialogTrigger, Field, Input, Label, Select, Switch } from "@nexus-cms/ui";
import { saveRedirectAction } from "@/actions/seo";
import { useAction } from "./use-action";

const TYPES = [
  { value: "301", label: "301 Moved permanently" },
  { value: "308", label: "308 Permanent (keeps method)" },
  { value: "302", label: "302 Found (temporary)" },
  { value: "307", label: "307 Temporary (keeps method)" },
];

export interface RedirectValue {
  id: string;
  sourcePath: string;
  destination: string;
  type: string;
  isActive: boolean;
}

/** Create (no `redirect`) or edit a redirect in a dialog. The service validates paths, type and loops. */
export function RedirectDialog({ siteId, redirect }: { siteId: string; redirect?: RedirectValue }) {
  const [open, setOpen] = useState(false);
  const { pending, error, setError, run } = useAction();
  const [source, setSource] = useState(redirect?.sourcePath ?? "");
  const [destination, setDestination] = useState(redirect?.destination ?? "");
  const [type, setType] = useState(redirect?.type ?? "301");
  const [isActive, setIsActive] = useState(redirect?.isActive ?? true);

  const reset = () => {
    setSource(redirect?.sourcePath ?? "");
    setDestination(redirect?.destination ?? "");
    setType(redirect?.type ?? "301");
    setIsActive(redirect?.isActive ?? true);
    setError(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return;
        if (o) reset();
        setOpen(o);
      }}
    >
      <DialogTrigger asChild>
        {redirect ? (
          <Button variant="ghost" size="icon" aria-label={`Edit redirect from ${redirect.sourcePath}`}>
            <PenLine aria-hidden="true" />
          </Button>
        ) : (
          <Button data-testid="new-redirect">
            <Plus aria-hidden="true" />
            New redirect
          </Button>
        )}
      </DialogTrigger>
      <DialogContent title={redirect ? "Edit redirect" : "New redirect"} description="Send visitors and search engines from an old address to a new one.">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => saveRedirectAction({ siteId, source, destination, type, isActive, ...(redirect ? { id: redirect.id } : {}) }), {
              success: redirect ? "Redirect saved" : "Redirect created",
              toastError: false,
              onSuccess: () => setOpen(false),
            });
          }}
        >
          {error ? <Alert tone="danger">{error.message}</Alert> : null}
          <Field label="From" required hint="A path on this website, e.g. /old-page">
            <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="/old-page" maxLength={2048} required spellCheck={false} autoFocus />
          </Field>
          <Field label="To" required hint="A path such as /new-page or a full https:// address">
            <Input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="/new-page" maxLength={2048} required spellCheck={false} />
          </Field>
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value)} options={TYPES} />
          </Field>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor={`redirect-active-${redirect?.id ?? "new"}`}>Active</Label>
            <Switch id={`redirect-active-${redirect?.id ?? "new"}`} checked={isActive} onCheckedChange={(c) => setIsActive(c === true)} />
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" loading={pending}>
              {redirect ? "Save redirect" : "Create redirect"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
