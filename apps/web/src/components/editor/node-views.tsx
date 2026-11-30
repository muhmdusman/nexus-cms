"use client";

import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";

type NodeViewProps = ReactNodeViewProps<HTMLElement>;
import type { AnyExtension, Node as TiptapNode } from "@tiptap/core";
import { useEffect, useState, type ComponentType, type ImgHTMLAttributes, type ReactNode } from "react";
import { FileText, Film, Pencil, RefreshCw, Repeat2, Trash2, Youtube, Blocks } from "lucide-react";
import { getBlock, renderBlock, type BlockRenderContext } from "@nexus-cms/blocks";
import { embedPlayerSrc, formatBytes } from "@nexus-cms/editor";
import { cn } from "@nexus-cms/ui";
import { dashboardMediaUrl } from "@/lib/media-url";
import { useEditorUi } from "./editor-context";

/**
 * An image from the dashboard media route that retries while the asset is still being processed
 * (the route answers 404 until the variants exist).
 */
export function RetryImage({ src, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setAttempt(0);
    setFailed(false);
  }, [src]);
  const url = attempt === 0 ? src : `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}`;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- alt comes from the caller's props
    <img
      {...props}
      src={url}
      data-loading-failed={failed || undefined}
      onError={() => {
        if (attempt >= 45) {
          setFailed(true);
          return;
        }
        setTimeout(() => setAttempt((a) => a + 1), Math.min(1000 + attempt * 500, 4000));
      }}
    />
  );
}

const blockContext: BlockRenderContext = {
  resolveImage: (assetId) => ({ src: dashboardMediaUrl(assetId, "medium"), alt: "" }),
  recentEntries: [],
  siteName: "",
};

function NodeActions({ children }: { children: ReactNode }) {
  return (
    <div
      className="absolute right-2 top-2 z-10 flex gap-1 rounded-md border border-border bg-surface p-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 group-data-[selected=true]:opacity-100 motion-reduce:transition-none"
      contentEditable={false}
    >
      {children}
    </div>
  );
}

function ActionButton({ label, onClick, children, tone }: { label: string; onClick: () => void; children: ReactNode; tone?: "danger" }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "inline-flex size-7 items-center justify-center rounded-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
        tone === "danger" ? "text-danger" : "text-fg",
      )}
    >
      {children}
    </button>
  );
}

function Shell({
  selected,
  label,
  actions,
  children,
  className,
  testId,
}: {
  selected: boolean;
  label: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <NodeViewWrapper
      className={cn("nx-node group relative my-4 rounded-md", selected && "nx-node-selected", className)}
      data-selected={selected}
      data-drag-handle=""
      contentEditable={false}
      role="group"
      aria-label={label}
      {...(testId ? { "data-testid": testId } : {})}
    >
      {children}
      {actions ? <NodeActions>{actions}</NodeActions> : null}
    </NodeViewWrapper>
  );
}

const posOf = (getPos: NodeViewProps["getPos"]): number | null => {
  const p = typeof getPos === "function" ? getPos() : undefined;
  return typeof p === "number" ? p : null;
};

function DeleteAction({ deleteNode, readOnly }: { deleteNode: () => void; readOnly: boolean }) {
  if (readOnly) return null;
  return (
    <ActionButton label="Delete" tone="danger" onClick={deleteNode}>
      <Trash2 className="size-4" aria-hidden />
    </ActionButton>
  );
}

function ImageView({ node, selected, deleteNode, getPos }: NodeViewProps) {
  const ui = useEditorUi();
  const assetId = String(node.attrs.assetId ?? "");
  const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
  const caption = typeof node.attrs.caption === "string" ? node.attrs.caption : "";
  return (
    <Shell
      selected={selected}
      label="Image"
      actions={
        ui.readOnly ? null : (
          <>
            <ActionButton
              label="Replace image"
              onClick={() => {
                const p = posOf(getPos);
                if (p !== null) ui.replaceMedia(p, "image");
              }}
            >
              <RefreshCw className="size-4" aria-hidden />
            </ActionButton>
            <DeleteAction deleteNode={deleteNode} readOnly={ui.readOnly} />
          </>
        )
      }
    >
      <figure className="m-0">
        <RetryImage
          src={dashboardMediaUrl(assetId, "medium")}
          alt={alt}
          data-asset-id={assetId}
          className="m-0 block max-h-[32rem] w-auto max-w-full rounded-md"
          draggable={false}
        />
        {caption ? <figcaption className="mt-1 text-sm text-muted-fg">{caption}</figcaption> : null}
        {!alt ? <p className="mt-1 text-xs text-warning">No alt text. Select the image to describe it.</p> : null}
      </figure>
    </Shell>
  );
}

function EmbedView({ node, selected, deleteNode }: NodeViewProps) {
  const ui = useEditorUi();
  const provider = String(node.attrs.provider ?? "");
  const videoId = String(node.attrs.videoId ?? "");
  const title = typeof node.attrs.title === "string" ? node.attrs.title : "";
  const src = embedPlayerSrc(provider, videoId);
  return (
    <Shell
      selected={selected}
      label={`${provider === "vimeo" ? "Vimeo" : "YouTube"} video`}
      actions={<DeleteAction deleteNode={deleteNode} readOnly={ui.readOnly} />}
    >
      <div className="overflow-hidden rounded-md border border-border bg-surface-2">
        {src ? (
          <div className="nx-embed-ratio relative">
            <iframe
              src={src}
              title={title || `${provider} video ${videoId}`}
              loading="lazy"
              sandbox="allow-scripts allow-same-origin allow-presentation"
              referrerPolicy="strict-origin-when-cross-origin"
              className="pointer-events-none"
              tabIndex={-1}
            />
            {/* Clicks select the node instead of starting the player. */}
            <div className="absolute inset-0" aria-hidden />
          </div>
        ) : null}
        <div className="flex items-center gap-2 px-3 py-2 text-sm">
          <Youtube className="size-4 text-muted-fg" aria-hidden />
          <span className="font-medium">{provider === "vimeo" ? "Vimeo" : "YouTube"}</span>
          <span className="truncate text-muted-fg">{title || videoId}</span>
        </div>
      </div>
    </Shell>
  );
}

function MediaCard({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-border bg-surface-2 px-4 py-3">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-fg">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-fg">{detail}</span>
      </span>
    </div>
  );
}

function useMediaBrief(assetId: string) {
  const ui = useEditorUi();
  const brief = ui.media[assetId];
  useEffect(() => {
    if (!brief && assetId) ui.requestMedia([assetId]);
  }, [assetId, brief, ui]);
  return brief;
}

function VideoView({ node, selected, deleteNode, getPos }: NodeViewProps) {
  const ui = useEditorUi();
  const assetId = String(node.attrs.assetId ?? "");
  const title = typeof node.attrs.title === "string" ? node.attrs.title : "";
  const brief = useMediaBrief(assetId);
  return (
    <Shell
      selected={selected}
      label="Video"
      actions={
        ui.readOnly ? null : (
          <>
            <ActionButton
              label="Replace video"
              onClick={() => {
                const p = posOf(getPos);
                if (p !== null) ui.replaceMedia(p, "video");
              }}
            >
              <RefreshCw className="size-4" aria-hidden />
            </ActionButton>
            <DeleteAction deleteNode={deleteNode} readOnly={ui.readOnly} />
          </>
        )
      }
    >
      <MediaCard
        icon={<Film className="size-5" aria-hidden />}
        title={title || brief?.filename || "Video"}
        detail={
          brief
            ? `${brief.filename}${brief.sizeBytes ? ` · ${formatBytes(brief.sizeBytes)}` : ""}`
            : "Video not available yet (processing, or removed from the library)"
        }
      />
    </Shell>
  );
}

function AttachmentView({ node, selected, deleteNode, getPos }: NodeViewProps) {
  const ui = useEditorUi();
  const assetId = String(node.attrs.assetId ?? "");
  const label = typeof node.attrs.label === "string" ? node.attrs.label : "";
  const brief = useMediaBrief(assetId);
  return (
    <Shell
      selected={selected}
      label="File"
      actions={
        ui.readOnly ? null : (
          <>
            <ActionButton
              label="Replace file"
              onClick={() => {
                const p = posOf(getPos);
                if (p !== null) ui.replaceMedia(p, "document");
              }}
            >
              <RefreshCw className="size-4" aria-hidden />
            </ActionButton>
            <DeleteAction deleteNode={deleteNode} readOnly={ui.readOnly} />
          </>
        )
      }
    >
      <MediaCard
        icon={<FileText className="size-5" aria-hidden />}
        title={label || brief?.filename || "File"}
        detail={
          brief
            ? `${brief.filename}${brief.sizeBytes ? ` · ${formatBytes(brief.sizeBytes)}` : ""}`
            : "File not available yet (processing, or removed from the library)"
        }
      />
    </Shell>
  );
}

function BlockPreview({ blockType, data }: { blockType: string; data: Record<string, unknown> }) {
  const rendered = renderBlock(blockType, data, blockContext);
  if (!rendered) return <p className="px-4 py-3 text-sm text-danger">This block&apos;s settings are incomplete or invalid. Edit it to fix them.</p>;
  return (
    <div className="nx-block-preview not-prose pointer-events-none max-h-80 overflow-hidden" inert>
      {rendered}
    </div>
  );
}

function BlockView({ node, selected, deleteNode, getPos }: NodeViewProps) {
  const ui = useEditorUi();
  const blockType = String(node.attrs.blockType ?? "");
  const data = (node.attrs.data ?? {}) as Record<string, unknown>;
  const def = getBlock(blockType);
  const edit = () => {
    const p = posOf(getPos);
    if (p !== null) ui.editBlock(p);
  };
  return (
    <Shell
      selected={selected}
      label={`Block: ${def?.label ?? blockType}`}
      actions={
        ui.readOnly ? null : (
          <>
            <ActionButton label="Edit block settings" onClick={edit}>
              <Pencil className="size-4" aria-hidden />
            </ActionButton>
            <DeleteAction deleteNode={deleteNode} readOnly={ui.readOnly} />
          </>
        )
      }
    >
      <div className="overflow-hidden rounded-md border border-border bg-bg" onDoubleClick={ui.readOnly ? undefined : edit}>
        <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-muted-fg">
          <Blocks className="size-3.5" aria-hidden /> {def?.label ?? `Unknown block "${blockType}"`}
        </div>
        {def ? (
          <BlockPreview blockType={blockType} data={data} />
        ) : (
          <p className="px-4 py-3 text-sm text-danger">This block type is not available. Delete the block or replace it.</p>
        )}
      </div>
    </Shell>
  );
}

function ReusableBlockView({ node, selected, deleteNode }: NodeViewProps) {
  const ui = useEditorUi();
  const blockId = String(node.attrs.blockId ?? "");
  const block = ui.reusable?.[blockId];
  return (
    <Shell
      selected={selected}
      label={`Reusable block${block ? `: ${block.name}` : ""}`}
      actions={<DeleteAction deleteNode={deleteNode} readOnly={ui.readOnly} />}
    >
      <div className="overflow-hidden rounded-md border border-dashed border-primary/60 bg-bg">
        <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-muted-fg">
          <Repeat2 className="size-3.5" aria-hidden />
          <span>Reusable block{block ? `: ${block.name}` : ""}</span>
          <a href={`/dashboard/sites/${ui.siteId}/blocks`} target="_blank" rel="noreferrer" className="ml-auto text-primary underline">
            Edit shared block
          </a>
        </div>
        {ui.reusable === null ? (
          <p className="px-4 py-3 text-sm text-muted-fg">Loading…</p>
        ) : block ? (
          <BlockPreview blockType={block.blockType} data={block.data} />
        ) : (
          <p className="px-4 py-3 text-sm text-danger">This reusable block no longer exists. It will not be shown on the site.</p>
        )}
      </div>
    </Shell>
  );
}

const VIEWS: Record<string, ComponentType<NodeViewProps>> = {
  image: ImageView,
  embed: EmbedView,
  video: VideoView,
  attachment: AttachmentView,
  block: BlockView,
  reusableBlock: ReusableBlockView,
};

/** `extend` hook for createExtensions: attaches the React node views without changing the schema. */
export function withNodeViews(name: string, ext: AnyExtension): AnyExtension {
  const View = VIEWS[name];
  if (!View || ext.type !== "node") return ext;
  return (ext as TiptapNode).extend({ addNodeView: () => ReactNodeViewRenderer(View) });
}
