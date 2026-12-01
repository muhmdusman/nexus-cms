"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getBlock, renderBlock, type BlockRenderContext } from "@nexus-cms/blocks";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Field, Input } from "@nexus-cms/ui";
import { saveReusableBlockAction } from "@/actions/blocks";
import { dashboardMediaUrl } from "@/lib/media-url";
import { BlockFieldsForm } from "./block-fields-form";
import { MediaSelect, type MediaOption } from "./media-select";
import { useAction } from "./use-action";

export interface BlockEditorProps {
  siteId: string;
  siteName: string;
  blockType: string;
  /** Present when editing an existing block. */
  id?: string;
  name?: string;
  data: Record<string, unknown>;
  media: MediaOption[];
  canEdit: boolean;
  usageCount?: number;
}

/** Edit a reusable block: generated form on the left, live preview (same renderer as the public site) on the right. */
export function BlockEditor({ siteId, siteName, blockType, id, name: initialName = "", data: initialData, media, canEdit, usageCount = 0 }: BlockEditorProps) {
  const router = useRouter();
  const def = getBlock(blockType);
  const { pending, error, run } = useAction();
  const [name, setName] = useState(initialName);
  const [data, setData] = useState<Record<string, unknown>>(initialData);
  const filenames = useMemo(() => new Map(media.map((m) => [m.id, m.filename])), [media]);

  const validation = useMemo(() => {
    if (!def) return null;
    const r = def.schema.safeParse(data);
    return r.success ? null : r.error.issues.slice(0, 8).map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message));
  }, [def, data]);

  const ctx: BlockRenderContext = useMemo(
    () => ({
      resolveImage: (assetId) => ({ src: dashboardMediaUrl(assetId, "medium"), alt: filenames.get(assetId) ?? "" }),
      recentEntries: [],
      siteName,
    }),
    [filenames, siteName],
  );
  const preview = useMemo(() => (validation ? null : renderBlock(blockType, data, ctx)), [blockType, data, ctx, validation]);

  const save = () =>
    run(() => saveReusableBlockAction({ siteId, name, blockType, data, ...(id ? { id } : {}) }), {
      success: id ? "Block saved" : "Block created",
      toastError: false,
      ...(id ? {} : { refresh: false, onSuccess: (v: { id: string }) => router.push(`/dashboard/sites/${siteId}/blocks/${v.id}`) }),
    });

  if (!def) return <Alert tone="danger" title="Unknown block type">{`"${blockType}" is not a registered block.`}</Alert>;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <form
        className="grid content-start gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        data-testid="block-editor"
      >
        {error ? (
          <Alert tone="danger" title="The block was not saved">
            {error.message}
          </Alert>
        ) : null}
        {!canEdit ? <Alert tone="info">You can view this block but not change it.</Alert> : null}
        {id && usageCount > 0 ? (
          <Alert tone="info">{`Used by ${usageCount} ${usageCount === 1 ? "entry" : "entries"}. Changes appear everywhere it is used.`}</Alert>
        ) : null}
        <Card>
          <CardContent className="grid gap-5 pt-6">
            <Field label="Name" required hint="Shown to editors when they insert the block">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} disabled={!canEdit} data-testid="block-name" />
            </Field>
            <BlockFieldsForm
              blockType={blockType}
              value={data}
              onChange={setData}
              disabled={!canEdit}
              mediaPicker={({ value, onChange }) => <MediaSelect value={value} onChange={onChange} media={media} disabled={!canEdit} />}
            />
          </CardContent>
        </Card>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={pending} disabled={name.trim() === ""} data-testid="save-block">
              {id ? "Save block" : "Create block"}
            </Button>
            {validation ? <span className="text-sm text-warning">Fix the issues shown in the preview first.</span> : null}
          </div>
        ) : null}
      </form>

      <Card className="xl:sticky xl:top-20 xl:self-start">
        <CardHeader>
          <CardTitle as="h2" className="text-base">
            Preview
          </CardTitle>
        </CardHeader>
        <CardContent>
          {validation ? (
            <Alert tone="warning" title="Not valid yet">
              <ul className="list-disc pl-5">
                {validation.map((v) => (
                  <li key={v}>{v}</li>
                ))}
              </ul>
            </Alert>
          ) : preview ? (
            // The public site's theme variables are not set here, so blocks use their light fallback colors.
            <div
              className="nx-block-preview overflow-hidden rounded-md border border-border bg-[var(--site-bg,#ffffff)] text-[var(--site-fg,#111827)]"
              data-testid="block-preview"
            >
              {preview}
            </div>
          ) : (
            <p className="text-sm text-muted-fg">This block renders nothing with the current content.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
