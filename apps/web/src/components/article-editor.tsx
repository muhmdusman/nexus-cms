"use client";

import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import {
  Bold,
  Code,
  Code2,
  ExternalLink,
  Eye,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArticleDetail, MediaItem } from "@nexus-cms/content";
import { isSafeHref, type Document } from "@nexus-cms/editor";
import { createExtensions } from "@nexus-cms/editor/tiptap";
import { publishAction, saveDraftAction, unpublishAction } from "@/actions/content";
import { Alert, Badge, Button, buttonClass, Card, Input, Label, Textarea } from "./ui";
import { MediaUploader } from "./media-uploader";

type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

interface Props {
  article: ArticleDetail;
  /** READY images of this site, for the picker. */
  media: MediaItem[];
  /** Public address of the article without its slug, ending in "/". The slug is appended as it is edited. */
  publicBase: string;
  previewUrl: string;
  /** Hint only. The database decides, and a refused publish shows its reason. */
  canPublish: boolean;
}

const thumb = (id: string, size: "thumbnail" | "small" = "thumbnail") => `/api/media/${id}/${size}`;

export function ArticleEditor({ article, media: initialMedia, publicBase, previewUrl, canPublish }: Props) {
  const [title, setTitle] = useState(article.title);
  const [slug, setSlug] = useState(article.slug);
  const [seo, setSeo] = useState(article.seo);
  const [featured, setFeatured] = useState<string | null>(article.featuredMediaId);
  const [docRev, setDocRev] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [status, setStatus] = useState(article.status);
  const [unpublishedChanges, setUnpublishedChanges] = useState(article.hasUnpublishedChanges);
  const [publishing, setPublishing] = useState(false);
  const [publishMessage, setPublishMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [media, setMedia] = useState(initialMedia);
  const [pickerOpen, setPickerOpen] = useState(false);

  const doc = useRef<Document>(article.document);
  const base = useRef(article.updatedAt);
  const saving = useRef(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const latest = useRef({ title, slug, seo, featured });
  latest.current = { title, slug, seo, featured };

  const editor = useEditor({
    extensions: useMemo(() => createExtensions(), []),
    content: { type: "doc", content: article.document.content as never },
    immediatelyRender: false,
    editorProps: { attributes: { class: "prose prose-neutral max-w-none focus:outline-none", "aria-label": "Article body", "data-testid": "editor-body" } },
    onUpdate: ({ editor: e }) => {
      // ProseMirror builds node attrs as null-prototype objects, which React's server-action encoder does not
      // treat as plain data. A JSON round trip yields ordinary objects (and drops anything not serializable).
      doc.current = JSON.parse(JSON.stringify({ version: 1, type: "doc", content: e.getJSON().content ?? [] })) as Document;
      setDocRev((r) => r + 1);
    },
  });

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (saving.current) {
      pending.current = true;
      return true;
    }
    saving.current = true;
    setSaveState("saving");
    let ok = true;
    try {
      do {
        pending.current = false;
        const l = latest.current;
        const r = await saveDraftAction({
          entryId: article.id,
          title: l.title.trim() === "" ? "Untitled" : l.title,
          slug: l.slug,
          document: doc.current,
          featuredMediaId: l.featured,
          seo: l.seo,
          baseUpdatedAt: base.current,
        });
        if (r.ok) {
          base.current = r.value.updatedAt;
          setSaveError(null);
          setUnpublishedChanges(true);
        } else {
          ok = false;
          setSaveError(r.details?.length ? `${r.message}: ${r.details[0]}` : r.message);
          setSaveState(r.code === "conflict" ? "conflict" : "error");
          return false;
        }
      } while (pending.current);
      setSaveState("saved");
    } finally {
      saving.current = false;
    }
    return ok;
  }, [article.id]);

  // Autosave: debounce every change.
  const seoKey = JSON.stringify(seo);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    setSaveState((s) => (s === "conflict" ? s : "dirty"));
    const t = setTimeout(() => void saveNow(), 1200);
    return () => clearTimeout(t);
  }, [title, slug, seoKey, featured, docRev, saveNow]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (saveState === "dirty" || saveState === "saving" || saveState === "error") e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [saveState]);

  async function publish() {
    setPublishing(true);
    setPublishMessage(null);
    try {
      if (!(await saveNow())) {
        setPublishMessage({ kind: "error", text: "Fix the save problem before publishing." });
        return;
      }
      const r = await publishAction(article.id);
      if (r.ok) {
        setStatus("published");
        setUnpublishedChanges(false);
        setPublishMessage({ kind: "success", text: "Published. The public page is live." });
      } else {
        setPublishMessage({ kind: "error", text: r.details?.length ? `${r.message} (${r.details[0]})` : r.message });
      }
    } finally {
      setPublishing(false);
    }
  }

  async function unpublish() {
    setPublishing(true);
    setPublishMessage(null);
    const r = await unpublishAction(article.id);
    if (r.ok) {
      setStatus("draft");
      setPublishMessage({ kind: "success", text: "Unpublished. The page is no longer public." });
    } else setPublishMessage({ kind: "error", text: r.message });
    setPublishing(false);
  }

  const addMedia = (m: { assetId: string; filename: string }, then?: () => void) => {
    setMedia((cur) => (cur.some((x) => x.id === m.assetId) ? cur : [{ id: m.assetId, filename: m.filename, status: "READY", width: null, height: null, rejectionReason: null, createdAt: new Date().toISOString() }, ...cur]));
    then?.();
  };

  const insertImage = (assetId: string, filename: string) => {
    editor?.chain().focus().insertContent({ type: "image", attrs: { assetId, alt: filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") } }).run();
    setPickerOpen(false);
  };

  const publicUrl = `${publicBase}${slug}`;
  const titleLen = (seo.seoTitle ?? title).length;
  const descLen = (seo.metaDescription ?? "").length;
  const readyMedia = media.filter((m) => m.status === "READY");

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-4">
        <div>
          <Label htmlFor="article-title">Title</Label>
          <Input id="article-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="text-lg font-semibold" data-testid="title-input" />
        </div>

        {editor ? <Toolbar editor={editor} onToggleImages={() => setPickerOpen((o) => !o)} imagesOpen={pickerOpen} /> : <div className="h-10 rounded-md bg-neutral-100" aria-hidden />}

        {pickerOpen ? (
          <Card className="space-y-3" >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Insert an image</h3>
              <MediaUploader siteId={article.siteId} multiple={false} label="Upload new" onReady={(m) => addMedia(m, () => insertImage(m.assetId, m.filename))} />
            </div>
            {readyMedia.length === 0 ? (
              <p className="text-sm text-neutral-500">No images yet. Upload one to insert it.</p>
            ) : (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5" data-testid="image-picker">
                {readyMedia.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => insertImage(m.id, m.filename)} className="block w-full overflow-hidden rounded-md border border-neutral-200 hover:border-brand-500 focus-visible:outline-2 focus-visible:outline-brand-500" title={m.filename}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumb(m.id)} alt={m.filename} className="aspect-square w-full object-cover" loading="lazy" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}

        <div className="min-h-80 rounded-lg border border-neutral-200 bg-white p-5 shadow-xs focus-within:border-brand-500">
          <EditorContent editor={editor} />
        </div>
      </div>

      <aside className="space-y-4" aria-label="Article settings">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Badge tone={status === "published" ? "green" : "amber"}>{status === "published" ? "Published" : "Draft"}</Badge>
              {status === "published" && unpublishedChanges ? <Badge tone="blue">Unpublished changes</Badge> : null}
            </div>
            <span className="text-xs text-neutral-500" role="status" aria-live="polite" data-testid="save-state" data-state={saveState}>
              {saveState === "saved" ? "All changes saved" : saveState === "saving" ? "Saving\u2026" : saveState === "dirty" ? "Unsaved changes" : saveState === "conflict" ? "Out of date" : "Not saved"}
            </span>
          </div>
          {saveError ? (
            <Alert kind="error">
              <span data-testid="save-error">{saveError}</span>
              {saveState === "conflict" ? (
                <>
                  {" "}
                  <button type="button" className="font-medium underline" onClick={() => window.location.reload()}>
                    Reload
                  </button>
                </>
              ) : null}
            </Alert>
          ) : null}
          {publishMessage ? <Alert kind={publishMessage.kind}>{publishMessage.text}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void publish()} disabled={publishing || saveState === "conflict" || (!canPublish && status !== "published")} data-testid="publish-button">
              {publishing ? "Working\u2026" : status === "published" ? "Publish changes" : "Publish"}
            </Button>
            {status === "published" ? (
              <Button type="button" variant="secondary" onClick={() => void unpublish()} disabled={publishing} data-testid="unpublish-button">
                Unpublish
              </Button>
            ) : null}
          </div>
          {!canPublish ? <p className="text-xs text-neutral-500">Your role cannot publish. Ask an editor to publish this article.</p> : null}
          <div className="flex flex-wrap gap-3 text-sm">
            <a href={previewUrl} target="_blank" rel="noreferrer" className={buttonClass("ghost", "px-2")} data-testid="preview-link">
              <Eye className="size-4" aria-hidden /> Preview
            </a>
            {status === "published" ? (
              <a href={publicUrl} target="_blank" rel="noreferrer" className={buttonClass("ghost", "px-2")} data-testid="live-link">
                <ExternalLink className="size-4" aria-hidden /> View live
              </a>
            ) : null}
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">Address</h2>
          <div>
            <Label htmlFor="slug">URL slug</Label>
            <Input id="slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} pattern="[a-z0-9]+(-[a-z0-9]+)*" data-testid="slug-input" />
            <p className="mt-1 break-all text-xs text-neutral-500">{publicUrl}</p>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">Featured image</h2>
          {featured ? (
            <div className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumb(featured, "small")} alt="Featured" className="w-full rounded-md border border-neutral-200" data-testid="featured-preview" />
              <Button type="button" variant="secondary" onClick={() => setFeatured(null)}>
                Remove
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <MediaUploader siteId={article.siteId} multiple={false} label="Upload featured image" onReady={(m) => addMedia(m, () => setFeatured(m.assetId))} />
              {readyMedia.length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-sm text-brand-700">Choose from library</summary>
                  <ul className="mt-2 grid grid-cols-4 gap-2">
                    {readyMedia.map((m) => (
                      <li key={m.id}>
                        <button type="button" onClick={() => setFeatured(m.id)} className="block w-full overflow-hidden rounded-md border border-neutral-200 hover:border-brand-500" title={m.filename}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={thumb(m.id)} alt={m.filename} className="aspect-square w-full object-cover" loading="lazy" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">Search appearance</h2>
          <div>
            <Label htmlFor="seo-title">SEO title</Label>
            <Input id="seo-title" value={seo.seoTitle ?? ""} onChange={(e) => setSeo({ ...seo, seoTitle: e.target.value })} maxLength={200} placeholder={title} data-testid="seo-title" />
            <Hint ok={titleLen >= 30 && titleLen <= 60}>{titleLen} characters. Titles of roughly 30-60 characters tend to display in full.</Hint>
          </div>
          <div>
            <Label htmlFor="seo-description">Meta description</Label>
            <Textarea id="seo-description" rows={3} value={seo.metaDescription ?? ""} onChange={(e) => setSeo({ ...seo, metaDescription: e.target.value })} maxLength={500} data-testid="seo-description" />
            <Hint ok={descLen >= 70 && descLen <= 160}>{descLen} characters. Descriptions of roughly 70-160 characters tend to display in full.</Hint>
          </div>
          <div>
            <Label htmlFor="seo-canonical">Canonical URL (optional)</Label>
            <Input id="seo-canonical" type="url" value={seo.canonicalUrl ?? ""} onChange={(e) => setSeo({ ...seo, canonicalUrl: e.target.value })} placeholder={publicUrl} />
          </div>
          <div>
            <Label htmlFor="seo-keyword">Focus keyword (optional)</Label>
            <Input id="seo-keyword" value={seo.focusKeyword ?? ""} onChange={(e) => setSeo({ ...seo, focusKeyword: e.target.value })} maxLength={100} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!seo.robotsIndex} onChange={(e) => setSeo({ ...seo, robotsIndex: !e.target.checked })} />
            Ask search engines not to index this page
          </label>
          <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3" aria-label="Search result preview">
            <div className="truncate text-xs text-neutral-500">{publicUrl}</div>
            <div className="truncate text-base text-blue-800">{seo.seoTitle || title || "Untitled"}</div>
            <div className="line-clamp-2 text-sm text-neutral-600">{seo.metaDescription || "No description. Search engines will pick text from the page."}</div>
          </div>
        </Card>
      </aside>
    </div>
  );
}

function Hint({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <p className={`mt-1 text-xs ${ok ? "text-green-700" : "text-neutral-500"}`}>{children}</p>;
}

function ToolButton({ label, icon: Icon, active, disabled, onClick, testId }: { label: string; icon: LucideIcon; active?: boolean; disabled?: boolean; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={`inline-flex size-8 items-center justify-center rounded-md text-neutral-700 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-40 ${active ? "bg-brand-100 text-brand-700" : ""}`}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

function Toolbar({ editor, onToggleImages, imagesOpen }: { editor: Editor; onToggleImages: () => void; imagesOpen: boolean }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      link: e.isActive("link"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      imageAlt: e.isActive("image") ? String(e.getAttributes("image").alt ?? "") : null,
    }),
  });
  const c = () => editor.chain().focus();

  function setLink() {
    const previous = editor.getAttributes("link").href as string | undefined;
    const href = window.prompt("Link address (https://, mailto: or a /path)", previous ?? "https://");
    if (href === null) return;
    if (href.trim() === "") {
      c().extendMarkRange("link").unsetLink().run();
      return;
    }
    if (!isSafeHref(href.trim())) {
      window.alert("That address is not allowed. Use https://, http://, mailto:, tel: or a relative path.");
      return;
    }
    c().extendMarkRange("link").setLink({ href: href.trim() }).run();
  }

  return (
    <div className="space-y-2">
      <div role="toolbar" aria-label="Text formatting" className="flex flex-wrap items-center gap-0.5 rounded-md border border-neutral-200 bg-white p-1">
        <ToolButton label="Bold" icon={Bold} active={s.bold} onClick={() => c().toggleBold().run()} testId="tool-bold" />
        <ToolButton label="Italic" icon={Italic} active={s.italic} onClick={() => c().toggleItalic().run()} />
        <ToolButton label="Underline" icon={Underline} active={s.underline} onClick={() => c().toggleUnderline().run()} />
        <ToolButton label="Strikethrough" icon={Strikethrough} active={s.strike} onClick={() => c().toggleStrike().run()} />
        <ToolButton label="Inline code" icon={Code} active={s.code} onClick={() => c().toggleCode().run()} />
        <span className="mx-1 h-5 w-px bg-neutral-200" aria-hidden />
        <ToolButton label="Heading 2" icon={Heading2} active={s.h2} onClick={() => c().toggleHeading({ level: 2 }).run()} testId="tool-h2" />
        <ToolButton label="Heading 3" icon={Heading3} active={s.h3} onClick={() => c().toggleHeading({ level: 3 }).run()} />
        <ToolButton label="Bulleted list" icon={List} active={s.bullet} onClick={() => c().toggleBulletList().run()} />
        <ToolButton label="Numbered list" icon={ListOrdered} active={s.ordered} onClick={() => c().toggleOrderedList().run()} />
        <ToolButton label="Quote" icon={Quote} active={s.quote} onClick={() => c().toggleBlockquote().run()} />
        <ToolButton label="Code block" icon={Code2} active={s.codeBlock} onClick={() => c().toggleCodeBlock().run()} />
        <ToolButton label="Divider" icon={Minus} onClick={() => c().setHorizontalRule().run()} />
        <ToolButton label="Link" icon={Link2} active={s.link} onClick={setLink} />
        <ToolButton label="Insert image" icon={ImagePlus} active={imagesOpen} onClick={onToggleImages} testId="tool-image" />
        <span className="mx-1 h-5 w-px bg-neutral-200" aria-hidden />
        <ToolButton label="Undo" icon={Undo2} disabled={!s.canUndo} onClick={() => c().undo().run()} />
        <ToolButton label="Redo" icon={Redo2} disabled={!s.canRedo} onClick={() => c().redo().run()} />
      </div>
      {s.imageAlt !== null ? (
        <div className="flex items-center gap-2">
          <Label htmlFor="image-alt">Alt text for selected image</Label>
          <Input id="image-alt" value={s.imageAlt} onChange={(e) => c().updateAttributes("image", { alt: e.target.value }).run()} maxLength={300} placeholder="Describe the image for people who cannot see it" data-testid="image-alt" />
        </div>
      ) : null}
    </div>
  );
}
