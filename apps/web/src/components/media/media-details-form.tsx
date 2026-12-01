"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert, Button, ConfirmDialog, Field, Input, Textarea, toast } from "@nexus-cms/ui";
import { deleteMediaAction, updateMediaAction } from "@/actions/media";

/** Title and alt text editor for one asset. */
export function MediaDetailsForm({
  siteId,
  assetId,
  title,
  altText,
  kind,
  canManage,
}: {
  siteId: string;
  assetId: string;
  title: string | null;
  altText: string | null;
  kind: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [t, setT] = useState(title ?? "");
  const [alt, setAlt] = useState(altText ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty = t !== (title ?? "") || alt !== (altText ?? "");

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateMediaAction({ siteId, assetId, title: t.trim() || null, altText: alt.trim() || null });
          if (r.ok) {
            setError(null);
            toast({ title: "Media details saved", tone: "success" });
            router.refresh();
          } else setError(r.message);
        });
      }}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field label="Title" hint="Shown in the media library and as a caption where blocks use it.">
        <Input value={t} onChange={(e) => setT(e.target.value)} maxLength={200} disabled={!canManage} data-testid="media-title" />
      </Field>
      {kind === "image" || kind === "video" ? (
        <Field
          label="Alt text"
          hint={
            kind === "image" ? "Describe the image for people who cannot see it. Leave empty only for decorative images." : "A short description of the video."
          }
        >
          <Textarea value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={300} rows={3} disabled={!canManage} data-testid="media-alt" />
        </Field>
      ) : null}
      {canManage ? (
        <div>
          <Button type="submit" loading={pending} disabled={!dirty}>
            Save details
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-fg">You can view this file but not edit it.</p>
      )}
    </form>
  );
}

/** Delete with confirmation. The service refuses while published content uses the file; its message is shown. */
export function DeleteMediaButton({
  siteId,
  assetId,
  filename,
  inPublishedUse,
}: {
  siteId: string;
  assetId: string;
  filename: string;
  inPublishedUse: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-3">
      {error ? (
        <Alert tone="danger" title="Not deleted">
          {error}
        </Alert>
      ) : null}
      <ConfirmDialog
        trigger={
          <Button variant="danger" data-testid="media-delete">
            Delete file
          </Button>
        }
        title={`Delete ${filename}?`}
        description={
          inPublishedUse
            ? "Published content or the site settings use this file, so the deletion will be refused. Remove it there first."
            : "The file and all its processed versions are removed. Drafts that use it lose the reference. This cannot be undone."
        }
        confirmLabel="Delete"
        onConfirm={async () => {
          const r = await deleteMediaAction({ siteId, assetId });
          if (r.ok) {
            toast({ title: "File deleted", tone: "success" });
            router.push(`/dashboard/sites/${siteId}/media`);
          } else {
            setError(r.message);
            toast({ title: "Not deleted", description: r.message, tone: "danger" });
          }
        }}
      />
    </div>
  );
}
