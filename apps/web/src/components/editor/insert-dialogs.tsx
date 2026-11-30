"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { ArrowLeft, Search, X } from "lucide-react";
import { BLOCKS, getBlock, validateBlockData } from "@nexus-cms/blocks";
import {
  documentToMarkdown,
  isSafeHref,
  markdownToDocument,
  MAX_MARKDOWN_LENGTH,
  parseEmbedUrl,
  plainText,
  type Document,
  type EmbedProvider,
} from "@nexus-cms/editor";
import type { ReusableBlock } from "@nexus-cms/content";
import { Alert, Button, ConfirmDialog, Dialog, DialogClose, DialogContent, DialogFooter, EmptyState, Field, Input, Skeleton, Textarea } from "@nexus-cms/ui";
import { BlockFieldsForm, blockDefaults } from "@/components/dashboard/block-fields-form";
import { MediaPicker } from "@/components/media/media-picker";
import { MediaUploader } from "@/components/media-uploader";
import { filenameToAlt } from "./field-values";

export type MediaKind = "image" | "video" | "document";
const NOUN: Record<MediaKind, string> = { image: "image", video: "video", document: "file" };

/**
 * Inline panel under the toolbar for inserting or replacing an image, video or file:
 * choose from the library (MediaPicker) or upload a new one, which is inserted once it is processed.
 */
export function MediaInsertPanel({
  siteId,
  kind,
  mode,
  onPick,
  onCancel,
}: {
  siteId: string;
  kind: MediaKind;
  mode: "insert" | "replace";
  onPick: (asset: { assetId: string; filename: string; alt: string }) => void;
  onCancel: () => void;
}) {
  const noun = NOUN[kind];
  return (
    <section
      className="grid gap-3 rounded-lg border border-border bg-surface p-4"
      aria-label={`${mode === "insert" ? "Insert" : "Replace"} ${noun}`}
      data-testid="media-insert-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {mode === "insert" ? "Insert" : "Replace"} {kind === "image" ? "an image" : `a ${noun}`}
        </h2>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onCancel}>
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <MediaPicker
          siteId={siteId}
          kind={kind}
          value={null}
          allowClear={false}
          label="Choose from library"
          onChange={(assetId, media) => {
            if (assetId)
              onPick({ assetId, filename: media?.filename ?? "", alt: media?.altText?.trim() || filenameToAlt(media?.title || media?.filename || "") });
          }}
        />
        <MediaUploader
          siteId={siteId}
          multiple={false}
          kinds={[kind]}
          label={`Upload new ${noun}`}
          onReady={(m) => onPick({ assetId: m.assetId, filename: m.filename, alt: filenameToAlt(m.filename) })}
        />
      </div>
      <p className="text-xs text-muted-fg">Uploads are scanned and processed first; the {noun} is inserted when it is ready.</p>
    </section>
  );
}

// ---------------------------------------------------------------------------- link

export function LinkDialog({
  open,
  onOpenChange,
  initialHref,
  onSubmit,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialHref: string;
  onSubmit: (href: string) => void;
  onRemove: () => void;
}) {
  const [href, setHref] = useState(initialHref);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setHref(initialHref || "https://");
      setError(null);
    }
  }, [open, initialHref]);
  const submit = () => {
    const v = href.trim();
    if (v === "" || v === "https://") {
      onRemove();
      return;
    }
    if (!isSafeHref(v)) {
      setError("Use an https://, http://, mailto: or tel: address, a /path or a #fragment.");
      return;
    }
    onSubmit(v);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={initialHref ? "Edit link" : "Add link"} description="Links are checked: scripts and other unsafe addresses are not allowed.">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Address" error={error ?? undefined}>
            <Input
              value={href}
              onChange={(e) => setHref(e.target.value)}
              autoFocus
              placeholder="https://example.com"
              maxLength={2048}
              data-testid="link-href"
            />
          </Field>
          <DialogFooter>
            {initialHref ? (
              <Button variant="ghost" onClick={onRemove}>
                Remove link
              </Button>
            ) : null}
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit">Apply</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------- embed

export function EmbedDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSubmit: (v: { provider: EmbedProvider; videoId: string; title: string }) => void;
}) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setUrl("");
      setTitle("");
      setError(null);
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Embed a video"
        description="Paste a YouTube or Vimeo link. Only these two providers are supported; the player loads in privacy mode."
      >
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = parseEmbedUrl(url);
            if (!parsed) {
              setError("This is not a YouTube or Vimeo video link (for example https://www.youtube.com/watch?v=… or https://vimeo.com/123456).");
              return;
            }
            onSubmit({ ...parsed, title: title.trim().slice(0, 200) });
          }}
        >
          <Field label="Video URL" error={error ?? undefined}>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} autoFocus placeholder="https://www.youtube.com/watch?v=…" data-testid="embed-url" />
          </Field>
          <Field label="Title" hint="Describes the video for screen readers.">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit">Embed</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------- custom blocks

const CATEGORY_LABEL: Record<string, string> = { content: "Content", marketing: "Marketing", media: "Media" };

/** Choose a block type (insert mode) and edit its fields with the shared BlockFieldsForm. */
export function BlockDialog({
  open,
  onOpenChange,
  siteId,
  initial,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  siteId: string;
  /** Set when editing an existing block. */
  initial: { blockType: string; data: Record<string, unknown> } | null;
  onSubmit: (blockType: string, data: Record<string, unknown>) => void;
}) {
  const [blockType, setBlockType] = useState<string | null>(null);
  const [data, setData] = useState<Record<string, unknown>>({});
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBlockType(initial?.blockType ?? null);
    setData(initial ? structuredClone(initial.data) : {});
    setQ("");
    setError(null);
  }, [open, initial]);

  const def = blockType ? getBlock(blockType) : undefined;
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return BLOCKS.filter((b) => !s || b.label.toLowerCase().includes(s) || b.description.toLowerCase().includes(s) || b.type.includes(s));
  }, [q]);

  const submit = () => {
    if (!blockType) return;
    const r = validateBlockData(blockType, data);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onSubmit(blockType, r.value);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={initial ? `Edit ${def?.label ?? "block"}` : def ? `Insert ${def.label}` : "Insert a block"}
        description={def ? def.description : "Blocks are ready-made sections such as a hero, pricing table or FAQ."}
        className="max-w-2xl"
      >
        {!blockType ? (
          <div className="grid gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-fg" aria-hidden />
              <Input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search blocks"
                aria-label="Search blocks"
                className="pl-9"
                autoFocus
              />
            </div>
            {list.length === 0 ? (
              <EmptyState headingLevel={3} title="No blocks match" description="Try another word." />
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2" data-testid="block-type-list">
                {list.map((b) => (
                  <li key={b.type}>
                    <button
                      type="button"
                      className="grid w-full gap-0.5 rounded-md border border-border p-3 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                      onClick={() => {
                        setBlockType(b.type);
                        setData(blockDefaults(b.type));
                        setError(null);
                      }}
                    >
                      <span className="text-sm font-medium">{b.label}</span>
                      <span className="text-xs text-muted-fg">{b.description}</span>
                      <span className="text-xs text-muted-fg">{CATEGORY_LABEL[b.category] ?? b.category}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {error ? (
              <Alert tone="danger" title="Check the block settings">
                {error}
              </Alert>
            ) : null}
            <BlockFieldsForm
              blockType={blockType}
              value={data}
              onChange={(next) => {
                setData(next);
                setError(null);
              }}
              mediaPicker={({ value, onChange }) => <MediaPicker siteId={siteId} kind="image" value={value} onChange={(id) => onChange(id)} />}
            />
            <DialogFooter>
              {!initial ? (
                <Button variant="ghost" onClick={() => setBlockType(null)}>
                  <ArrowLeft className="size-4" aria-hidden /> Other blocks
                </Button>
              ) : null}
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <Button type="submit" data-testid="block-submit">
                {initial ? "Save block" : "Insert block"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------- reusable blocks

export function ReusableBlockDialog({
  open,
  onOpenChange,
  siteId,
  blocks,
  error,
  onReload,
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  siteId: string;
  blocks: ReusableBlock[] | null;
  error: string | null;
  onReload: () => void;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  useEffect(() => {
    if (open) {
      setQ("");
      onReload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload each time the dialog opens
  }, [open]);
  const s = q.trim().toLowerCase();
  const list = (blocks ?? []).filter((b) => !s || b.name.toLowerCase().includes(s) || b.blockType.includes(s));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Insert a reusable block"
        description="Reusable blocks are shared: editing one updates every page that uses it."
        className="max-w-xl"
      >
        <div className="grid gap-3">
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search reusable blocks"
            aria-label="Search reusable blocks"
            autoFocus
          />
          {error ? (
            <Alert tone="danger" title="Could not load reusable blocks">
              {error}{" "}
              <Button variant="link" size="sm" className="h-auto px-0" onClick={onReload}>
                Try again
              </Button>
            </Alert>
          ) : blocks === null ? (
            <div className="grid gap-2">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : list.length === 0 ? (
            <EmptyState
              headingLevel={3}
              title={blocks.length === 0 ? "No reusable blocks yet" : "No matches"}
              description={blocks.length === 0 ? "Create shared blocks in the block library of this site." : "Try another word."}
              {...(blocks.length === 0
                ? {
                    action: (
                      <a href={`/dashboard/sites/${siteId}/blocks`} className="text-sm font-medium text-primary underline" target="_blank" rel="noreferrer">
                        Open the block library
                      </a>
                    ),
                  }
                : {})}
            />
          ) : (
            <ul className="grid max-h-80 gap-1 overflow-y-auto" data-testid="reusable-block-list">
              {list.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => onPick(b.id)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{b.name}</span>
                      <span className="block text-xs text-muted-fg">
                        {getBlock(b.blockType)?.label ?? b.blockType} · used in {b.usageCount} {b.usageCount === 1 ? "entry" : "entries"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------- markdown

/** Import Markdown (pasted or from a .md file) into the document, replacing it or inserting after the current block. */
export function MarkdownImportDialog({
  open,
  onOpenChange,
  onReplace,
  onInsert,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onReplace: (doc: Document) => void;
  onInsert: (doc: Document) => void;
}) {
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fileId = useId();
  useEffect(() => {
    if (open) {
      setSource("");
      setError(null);
    }
  }, [open]);

  const parsed = useMemo((): { doc: Document; blocks: number; words: number } | { error: string } | null => {
    if (!source.trim()) return null;
    try {
      const doc = markdownToDocument(source);
      const text = plainText(doc);
      return { doc, blocks: doc.content.length, words: text ? text.split(/\s+/).length : 0 };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "This Markdown could not be converted." };
    }
  }, [source]);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_MARKDOWN_LENGTH * 4) {
      setError("This file is too large to import.");
      return;
    }
    if (!/\.(md|markdown|txt)$/i.test(file.name) && !/^text\//.test(file.type)) {
      setError("Choose a Markdown (.md) or plain text file.");
      return;
    }
    setError(null);
    setSource(await file.text());
  };

  const ok = parsed && "doc" in parsed ? parsed : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Import Markdown"
        description="Paste Markdown or choose a .md file. HTML is removed; images become links because they are not in the media library."
        className="max-w-2xl"
      >
        <div className="grid gap-4">
          <div className="flex items-center gap-3">
            <label
              htmlFor={fileId}
              className="inline-flex cursor-pointer items-center rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:bg-surface-2 focus-within:outline-2 focus-within:outline-ring"
            >
              Choose file
              <input
                id={fileId}
                type="file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                className="sr-only"
                onChange={(e) => void readFile(e.target.files?.[0])}
                data-testid="markdown-file"
              />
            </label>
            <span className="text-xs text-muted-fg">or paste below</span>
          </div>
          <Field label="Markdown" error={error ?? (parsed && "error" in parsed ? parsed.error : undefined)}>
            <Textarea
              rows={12}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="font-mono text-sm"
              maxLength={MAX_MARKDOWN_LENGTH}
              data-testid="markdown-source"
            />
          </Field>
          {ok ? (
            <p className="text-sm text-muted-fg" role="status">
              {ok.blocks} {ok.blocks === 1 ? "block" : "blocks"}, {ok.words} words.
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button variant="secondary" disabled={!ok} onClick={() => ok && onInsert(ok.doc)}>
              Insert after current block
            </Button>
            <ConfirmDialog
              trigger={<Button disabled={!ok}>Replace document</Button>}
              title="Replace the whole document?"
              description="The current body is replaced by the imported Markdown. You can undo this with Ctrl+Z, and earlier revisions stay in the history."
              confirmLabel="Replace"
              onConfirm={() => {
                if (ok) onReplace(ok.doc);
              }}
            />
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Downloads the document as Markdown. */
export function downloadMarkdown(doc: Document, filename: string): void {
  const blob = new Blob([documentToMarkdown(doc)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename || "entry"}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
