"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/core";
import { ArrowLeft, ExternalLink, Eye, Send } from "lucide-react";
import type { EntryDetail, RelatedEntry, ReusableBlock, SaveEntryInput, SeoFields } from "@nexus-cms/content";
import { extractSeoSignals, validateDocument, type Document } from "@nexus-cms/editor";
import { createExtensions, createSlashCommand, type SlashRequestKind } from "@nexus-cms/editor/tiptap";
import { analyzeSeo } from "@nexus-cms/seo";
import { Alert, Button, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger, buttonVariants, cn } from "@nexus-cms/ui";
import {
  archiveEntryAction,
  cancelScheduleAction,
  deleteEntryAction,
  duplicateEntryAction,
  listReusableBlocksAction,
  mediaInfoAction,
  publishEntryAction,
  requestChangesAction,
  requestReviewAction,
  restoreEntryAction,
  saveEntryAction,
  scheduleUnpublishAction,
  schedulePublishAction,
  unpublishEntryAction,
  type MediaBrief,
  type WorkflowResult,
  type WorkflowState,
} from "@/actions/editor";
import { DocumentPanel, entryPath, SLUG_RE } from "./document-panel";
import { clearBackups, decideBackup, readLatestBackup, writeBackup, type DraftBackup, type DraftSnapshot } from "./draft-backup";
import { EditorUiContext, type EditorUi } from "./editor-context";
import { insertAfterCurrentBlock, insertBlockNode } from "./editor-insert";
import { fromRawFields, relationErrors, toRawFields, type RawFieldValues } from "./field-values";
import {
  BlockDialog,
  downloadMarkdown,
  EmbedDialog,
  LinkDialog,
  MarkdownImportDialog,
  MediaInsertPanel,
  ReusableBlockDialog,
  type MediaKind,
} from "./insert-dialogs";
import { withNodeViews } from "./node-views";
import { PublishingPanel, StatusBadges } from "./publishing-panel";
import { canonicalError, SeoPanel } from "./seo-panel";
import { noopBridge, SlashMenu, slashRender, type SlashBridge } from "./slash-menu";
import { NodeInspector, Toolbar, type InsertKind } from "./toolbar";

export interface EntryEditorProps {
  entry: EntryDetail;
  siteName: string;
  /** Absolute address of the site's home page, e.g. https://cms.example/s/acme/blog (no trailing slash). */
  publicBase: string;
  /** Host of the public site, for internal/external link checks. */
  siteHost: string;
  /** Names and kinds of the media the document already uses. */
  initialMedia: Record<string, MediaBrief>;
}

type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict" | "invalid";
type Notice = { tone: "success" | "danger" | "info"; text: string };
type DialogState =
  | { kind: "embed" | "reusableBlock" | "markdown"; at: number | null }
  | { kind: "link"; href: string }
  | { kind: "block"; at: number | null; editPos: number | null; initial: { blockType: string; data: Record<string, unknown> } | null };

const AUTOSAVE_MS = 1500;
const SAVE_LABEL: Record<SaveState, string> = {
  saved: "All changes saved",
  dirty: "Unsaved changes",
  saving: "Saving…",
  error: "Not saved",
  conflict: "Out of date",
  invalid: "Saved, except fields with errors",
};

const toDocument = (e: Editor): Document =>
  // ProseMirror attrs are null-prototype objects; a JSON round trip gives plain data the action encoder accepts.
  JSON.parse(JSON.stringify({ version: 1, type: "doc", content: e.getJSON().content ?? [] })) as Document;

const normalizeDoc = (d: unknown): unknown => {
  const r = validateDocument(d);
  return r.ok ? r.value : d;
};

/** localStorage, or null where the browser refuses access (privacy modes, sandboxed frames). */
const safeStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const errorText = (r: { message: string; details?: string[] }): string =>
  r.details?.length && r.details[0] !== r.message ? `${r.message}: ${r.details[0]}` : r.message;

function workflowFrom(entry: EntryDetail): WorkflowState {
  return {
    status: entry.status,
    reviewStatus: entry.reviewStatus,
    reviewNote: entry.reviewNote,
    updatedAt: entry.updatedAt,
    publishedAt: entry.publishedAt,
    scheduledFor: entry.scheduledFor,
    unpublishAt: entry.unpublishAt,
    hasUnpublishedChanges: entry.hasUnpublishedChanges,
    slug: entry.slug,
    path: entry.path,
    versionCount: entry.versionCount,
  };
}

function Counts({ editor }: { editor: Editor }) {
  const c = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const cc = (e.storage as unknown as { characterCount?: { words: () => number; characters: () => number } }).characterCount;
      return { words: cc?.words() ?? 0, chars: cc?.characters() ?? 0 };
    },
  });
  return (
    <p className="text-xs text-muted-fg" data-testid="word-count" aria-live="off">
      {c.words} {c.words === 1 ? "word" : "words"} · {c.chars} characters
    </p>
  );
}

export function EntryEditor({ entry, siteName, publicBase, siteHost, initialMedia }: EntryEditorProps) {
  const router = useRouter();
  const entryId = entry.id;
  const siteId = entry.siteId;
  const canEdit = entry.canEdit;
  const readOnly = !canEdit;
  const hasBody = entry.type.hasBody;
  const defs = entry.type.fields;
  const referenceKeys = useMemo(() => defs.filter((d) => d.type === "reference").map((d) => d.key), [defs]);

  // ------------------------------------------------------------------ form state
  const [title, setTitle] = useState(entry.title);
  const [slug, setSlug] = useState(entry.slug);
  const [summary, setSummary] = useState(entry.summary ?? "");
  const [featured, setFeatured] = useState<string | null>(entry.featuredMediaId);
  const [seo, setSeo] = useState<SeoFields>(entry.seo);
  const [rawFields, setRawFields] = useState<RawFieldValues>(() => toRawFields(defs, entry.fields));
  const [relations, setRelations] = useState<Record<string, RelatedEntry[]>>(() => Object.fromEntries(referenceKeys.map((k) => [k, entry.relations[k] ?? []])));
  const [docRev, setDocRev] = useState(0);
  const docRef = useRef<Document>(entry.document);

  // ------------------------------------------------------------------ save and workflow state
  const [wf, setWf] = useState<WorkflowState>(() => workflowFrom(entry));
  const baseRef = useRef(entry.updatedAt);
  const savedCanonical = useRef(entry.seo.canonicalUrl);
  const [saveState, setSaveStateRaw] = useState<SaveState>("saved");
  const saveStateRef = useRef<SaveState>("saved");
  const setSaveState = useCallback((s: SaveState | ((p: SaveState) => SaveState)) => {
    setSaveStateRaw((prev) => {
      const next = typeof s === "function" ? s(prev) : s;
      saveStateRef.current = next;
      return next;
    });
  }, []);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<{ backup: DraftBackup; serverChanged: boolean } | null>(null);
  const recoveryRef = useRef(recovery);
  recoveryRef.current = recovery;

  // ------------------------------------------------------------------ UI state
  const [tab, setTab] = useState("document");
  const [panel, setPanel] = useState<{ kind: MediaKind; mode: "insert" | "replace"; at: number | null } | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [media, setMedia] = useState<Record<string, MediaBrief>>(initialMedia);
  const [reusable, setReusable] = useState<ReusableBlock[] | null>(null);
  const [reusableError, setReusableError] = useState<string | null>(null);

  // Derived validation
  const fieldResult = useMemo(() => fromRawFields(defs, rawFields), [defs, rawFields]);
  const relErrs = useMemo(() => relationErrors(defs, relations), [defs, relations]);
  const [takenSlug, setTakenSlug] = useState<string | null>(null);
  const takenSlugRef = useRef<string | null>(null);
  const slugError =
    slug === ""
      ? "Enter an address"
      : !SLUG_RE.test(slug)
        ? "Use lowercase letters, digits and single hyphens"
        : slug === takenSlug
          ? "Another entry already uses this address. Choose another one."
          : null;

  const latest = useRef({ title, slug, summary, featured, seo, rawFields, relations, fieldResult, relErrs, slugError });
  latest.current = { title, slug, summary, featured, seo, rawFields, relations, fieldResult, relErrs, slugError };

  const snapshot = useCallback((): DraftSnapshot => {
    const l = latest.current;
    return {
      title: l.title,
      slug: l.slug,
      summary: l.summary,
      featuredMediaId: l.featured,
      seo: l.seo,
      fields: l.rawFields,
      relations: l.relations,
      document: hasBody ? docRef.current : null,
    };
  }, [hasBody]);

  // ------------------------------------------------------------------ editor
  const slashBridge = useRef<SlashBridge>(noopBridge);
  const onSlashRequest = useRef<(kind: SlashRequestKind, at: number) => void>(() => {});
  const extensions = useMemo(
    () => [
      ...createExtensions({ placeholder: "Write, or type / for commands", extend: withNodeViews }),
      createSlashCommand({ onRequest: (kind, range) => onSlashRequest.current(kind, range.from), render: slashRender(slashBridge) }),
    ],
    [],
  );
  const editor = useEditor({
    extensions,
    content: { type: "doc", content: entry.document.content as JSONContent[] },
    immediatelyRender: false,
    editable: canEdit && hasBody,
    editorProps: {
      attributes: {
        class: "prose dark:prose-invert max-w-none focus:outline-none",
        "aria-label": `${entry.type.name} body`,
        "data-testid": "editor-body",
      },
    },
    onUpdate: ({ editor: e }) => {
      docRef.current = toDocument(e);
      setDocRev((r) => r + 1);
    },
  });

  // ------------------------------------------------------------------ saving
  const dirtyRef = useRef(false);
  const pendingRef = useRef(false);
  const loopRef = useRef<Promise<boolean> | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSaveRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));

  /** Runs `fn` after every earlier save or workflow action has finished (they all move `updatedAt`). */
  const serial = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const p = queueRef.current.then(fn, fn);
    queueRef.current = p.catch(() => undefined);
    return p;
  }, []);

  const buildInput = useCallback((): { input: SaveEntryInput; partial: boolean } => {
    const l = latest.current;
    let partial = false;
    const canonicalBad = canonicalError(l.seo.canonicalUrl) !== null;
    const slugBad = l.slugError !== null || l.slug === takenSlugRef.current;
    if (canonicalBad || slugBad || Object.keys(l.fieldResult.errors).length || Object.keys(l.relErrs).length) partial = true;
    const input: SaveEntryInput = {
      entryId,
      title: l.title.trim() === "" ? "Untitled" : l.title.trim(),
      summary: l.summary,
      featuredMediaId: l.featured,
      seo: { ...l.seo, canonicalUrl: canonicalBad ? savedCanonical.current : l.seo.canonicalUrl },
      baseUpdatedAt: baseRef.current,
      ...(slugBad ? {} : { slug: l.slug }),
      ...(hasBody ? { document: docRef.current } : {}),
      ...(Object.keys(l.fieldResult.errors).length ? {} : { fields: l.fieldResult.values }),
      ...(Object.keys(l.relErrs).length ? {} : { relations: Object.fromEntries(referenceKeys.map((k) => [k, (l.relations[k] ?? []).map((r) => r.id)])) }),
    };
    return { input, partial };
  }, [entryId, hasBody, referenceKeys]);

  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runSave = useCallback(async (): Promise<boolean> => {
    setSaveState("saving");
    let partial = false;
    do {
      pendingRef.current = false;
      dirtyRef.current = false;
      const built = buildInput();
      partial = built.partial;
      let r: Awaited<ReturnType<typeof saveEntryAction>>;
      try {
        r = await saveEntryAction(built.input, siteId);
      } catch {
        // Network failure or server crash: keep the changes, show it, retry shortly.
        dirtyRef.current = true;
        pendingRef.current = false;
        setSaveError("Could not reach the server. Your changes are kept in this browser and saving is retried.");
        setSaveState("error");
        if (retryRef.current) clearTimeout(retryRef.current);
        retryRef.current = setTimeout(() => void requestSaveRef.current(), 5000);
        return false;
      }
      if (!r.ok && r.code === "slug_taken" && built.input.slug !== undefined) {
        // Keep saving everything else; the address field shows the problem.
        takenSlugRef.current = built.input.slug;
        setTakenSlug(built.input.slug);
        pendingRef.current = true;
        continue;
      }
      if (!r.ok) {
        dirtyRef.current = true;
        pendingRef.current = false;
        setSaveError(errorText(r));
        setSaveState(r.code === "conflict" ? "conflict" : "error");
        return false;
      }
      baseRef.current = r.value.updatedAt;
      if (built.input.seo) savedCanonical.current = built.input.seo.canonicalUrl ?? null;
      setWf((w) => ({
        ...w,
        updatedAt: r.value.updatedAt,
        slug: r.value.slug,
        path: r.value.path,
        hasUnpublishedChanges: w.status === "published" ? true : w.hasUnpublishedChanges,
        reviewStatus: w.reviewStatus === "changes_requested" ? "none" : w.reviewStatus,
      }));
    } while (pendingRef.current);
    setSaveError(null);
    const store = safeStorage();
    if (store && !dirtyRef.current && !partial) clearBackups(store, entryId);
    setSaveState(dirtyRef.current ? "dirty" : partial ? "invalid" : "saved");
    return true;
  }, [buildInput, entryId, setSaveState, siteId]);

  const requestSave = useCallback((): Promise<boolean> => {
    if (readOnly) return Promise.resolve(true);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (loopRef.current) {
      pendingRef.current = true;
      return loopRef.current;
    }
    const p = serial(runSave).finally(() => {
      loopRef.current = null;
      if (pendingRef.current && saveStateRef.current !== "conflict") void requestSave();
    });
    loopRef.current = p;
    return p;
  }, [readOnly, runSave, serial]);
  requestSaveRef.current = requestSave;

  /** Saves pending changes first; resolves false if they could not be saved. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (saveStateRef.current === "conflict") return false;
    if (dirtyRef.current || loopRef.current || saveStateRef.current === "error") return requestSave();
    return true;
  }, [requestSave]);

  // Change detection: every edit marks the form dirty, writes the local backup and schedules an autosave.
  const seoKey = JSON.stringify(seo);
  const fieldsKey = JSON.stringify(rawFields);
  const relationsKey = JSON.stringify(Object.entries(relations).map(([k, v]) => [k, v.map((x) => x.id)]));
  const changeKey = `${title}\u0000${slug}\u0000${summary}\u0000${featured}\u0000${seoKey}\u0000${fieldsKey}\u0000${relationsKey}\u0000${docRev}`;
  const lastKey = useRef(changeKey);
  useEffect(() => {
    if (changeKey === lastKey.current) return;
    lastKey.current = changeKey;
    if (readOnly) return;
    dirtyRef.current = true;
    setSaveState((s) => (s === "conflict" ? s : "dirty"));
    if (recoveryRef.current) return; // Decide about the local backup first.
    const store = safeStorage();
    if (store) writeBackup(store, { v: 1, entryId, baseUpdatedAt: baseRef.current, savedAt: Date.now(), snapshot: snapshot() });
    if (saveStateRef.current === "conflict") return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void requestSave();
    }, AUTOSAVE_MS);
  }, [changeKey, entryId, readOnly, requestSave, setSaveState, snapshot]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (retryRef.current) clearTimeout(retryRef.current);
    },
    [],
  );

  // Draft recovery: a local backup newer than the server copy is offered once, on load.
  useEffect(() => {
    if (readOnly) return;
    const storage = safeStorage();
    if (!storage) return;
    const backup = readLatestBackup(storage, entryId);
    if (!backup) return;
    const server: DraftSnapshot = {
      title: entry.title,
      slug: entry.slug,
      summary: entry.summary ?? "",
      featuredMediaId: entry.featuredMediaId,
      seo: entry.seo,
      fields: toRawFields(defs, entry.fields),
      relations: Object.fromEntries(referenceKeys.map((k) => [k, entry.relations[k] ?? []])),
      document: hasBody ? normalizeDoc(entry.document) : null,
    };
    const decision = decideBackup(
      { ...backup, snapshot: { ...backup.snapshot, document: hasBody ? normalizeDoc(backup.snapshot.document) : null } },
      { updatedAt: entry.updatedAt, snapshot: server },
    );
    if (decision.offer) setRecovery({ backup, serverChanged: decision.serverChanged });
    else clearBackups(storage, entryId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, against the copy the page was loaded with
  }, []);

  const restoreBackup = () => {
    if (!recovery) return;
    const s = recovery.backup.snapshot;
    setTitle(s.title);
    setSlug(s.slug);
    setSummary(s.summary);
    setFeatured(s.featuredMediaId);
    setSeo({ ...entry.seo, ...s.seo });
    setRawFields(Object.fromEntries(Object.entries(s.fields).map(([k, v]) => [k, typeof v === "boolean" ? v : String(v)])));
    setRelations(Object.fromEntries(referenceKeys.map((k) => [k, s.relations[k] ?? []])));
    if (hasBody && editor && s.document && typeof s.document === "object") {
      const doc = normalizeDoc(s.document) as Document;
      editor.commands.setContent({ type: "doc", content: (doc.content ?? []) as JSONContent[] });
      docRef.current = toDocument(editor);
      setDocRev((r) => r + 1);
    }
    setRecovery(null);
    setNotice({ tone: "info", text: "Your unsaved changes were restored. They are being saved now." });
    // The change effect writes a fresh backup and schedules the save.
  };

  const discardBackup = () => {
    const store = safeStorage();
    if (store) clearBackups(store, entryId);
    setRecovery(null);
    if (dirtyRef.current) void requestSave();
  };

  // Ctrl/Cmd+S saves now, Ctrl/Cmd+K edits the link in the body.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        if (!readOnly && !recoveryRef.current) void requestSave();
      } else if (k === "k" && editor?.isFocused && !readOnly) {
        e.preventDefault();
        setDialog({ kind: "link", href: String(editor.getAttributes("link").href ?? "") });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor, readOnly, requestSave]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveState !== "saved" && saveState !== "invalid") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveState]);

  // ------------------------------------------------------------------ media names and reusable blocks for node views
  const requested = useRef(new Map<string, number>(Object.keys(initialMedia).map((id) => [id, Date.now()])));
  const requestMedia = useCallback(
    (ids: string[]) => {
      const now = Date.now();
      const wanted = ids.filter((id) => {
        const at = requested.current.get(id);
        return at === undefined || now - at > 15_000;
      });
      if (wanted.length === 0) return;
      for (const id of wanted) requested.current.set(id, now);
      void mediaInfoAction(siteId, wanted).then((r) => {
        if (r.ok && Object.keys(r.value).length) setMedia((m) => ({ ...m, ...r.value }));
      });
    },
    [siteId],
  );

  const loadReusable = useCallback(() => {
    setReusableError(null);
    void listReusableBlocksAction(siteId).then((r) => {
      if (r.ok) setReusable(r.value);
      else setReusableError(r.message);
    });
  }, [siteId]);
  useEffect(() => {
    if (hasBody) loadReusable();
  }, [hasBody, loadReusable]);

  const reusableMap = useMemo(() => (reusable ? Object.fromEntries(reusable.map((b) => [b.id, b])) : null), [reusable]);

  const editBlock = useCallback(
    (pos: number) => {
      const node = editor?.state.doc.nodeAt(pos);
      if (!node || node.type.name !== "block") return;
      setDialog({
        kind: "block",
        at: null,
        editPos: pos,
        initial: { blockType: String(node.attrs.blockType ?? ""), data: JSON.parse(JSON.stringify(node.attrs.data ?? {})) as Record<string, unknown> },
      });
    },
    [editor],
  );

  const ui = useMemo<EditorUi>(
    () => ({
      siteId,
      readOnly,
      media,
      requestMedia,
      reusable: reusableMap,
      editBlock,
      replaceMedia: (pos, kind) => setPanel({ kind, mode: "replace", at: pos }),
    }),
    [siteId, readOnly, media, requestMedia, reusableMap, editBlock],
  );

  // ------------------------------------------------------------------ insertion
  const openInsert = useCallback((kind: InsertKind | SlashRequestKind, at: number | null) => {
    switch (kind) {
      case "image":
      case "video":
        setPanel({ kind, mode: "insert", at });
        break;
      case "attachment":
        setPanel({ kind: "document", mode: "insert", at });
        break;
      case "embed":
      case "reusableBlock":
        setDialog({ kind, at });
        break;
      case "block":
        setDialog({ kind: "block", at, editPos: null, initial: null });
        break;
    }
  }, []);
  onSlashRequest.current = (kind, at) => openInsert(kind, at);

  const onMediaPicked = (asset: { assetId: string; filename: string; alt: string }) => {
    if (!editor || !panel) return;
    const assetId = asset.assetId.toLowerCase();
    if (asset.filename)
      setMedia((m) => (m[assetId] ? m : { ...m, [assetId]: { kind: panel.kind, filename: asset.filename, alt: null, mimeType: null, sizeBytes: null } }));
    requestMedia([assetId]);
    const type = panel.kind === "image" ? "image" : panel.kind === "video" ? "video" : "attachment";
    if (panel.mode === "replace" && panel.at !== null) {
      editor.chain().focus().setNodeSelection(panel.at).updateAttributes(type, { assetId }).run();
    } else {
      const attrs = type === "image" ? { assetId, alt: asset.alt || null } : type === "video" ? { assetId, title: null } : { assetId, label: "" };
      insertBlockNode(editor, panel.at, { type, attrs });
    }
    setPanel(null);
  };

  const exportMarkdown = () => downloadMarkdown(docRef.current, latest.current.slug || "entry");

  // ------------------------------------------------------------------ workflow
  const runWorkflow = async <T,>(label: string, fn: () => Promise<WorkflowResult<T>>, success: string | null): Promise<T | null> => {
    setBusy(label);
    setNotice(null);
    try {
      if (!readOnly && !(await flush())) {
        setNotice({ tone: "danger", text: "Your latest changes could not be saved. Fix the save problem first." });
        return null;
      }
      const r = await serial(fn);
      if (!r.ok) {
        setNotice({ tone: "danger", text: errorText(r) });
        return null;
      }
      if (r.value.state) {
        baseRef.current = r.value.state.updatedAt;
        setWf(r.value.state);
      }
      if (success) setNotice({ tone: "success", text: success });
      return r.value.result;
    } catch {
      setNotice({ tone: "danger", text: "Could not reach the server. Check your connection and try again." });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const publish = () => void runWorkflow("publish", () => publishEntryAction(entryId), "Published. The public page is live.");
  const unpublish = () => void runWorkflow("unpublish", () => unpublishEntryAction(entryId), "Unpublished. The page is no longer public.");

  const duplicate = async () => {
    setBusy("duplicate");
    setNotice(null);
    try {
      if (!(await flush())) {
        setNotice({ tone: "danger", text: "Save your changes before duplicating." });
        return;
      }
      const r = await duplicateEntryAction(entryId).catch(() => ({ ok: false as const, code: "network", message: "Could not reach the server. Try again." }));
      if (!r.ok) setNotice({ tone: "danger", text: errorText(r) });
      else router.push(`/dashboard/entries/${r.value.id}`);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    // On success the action redirects to the content list, so clean up first.
    const store = safeStorage();
    if (store) clearBackups(store, entryId);
    if (timerRef.current) clearTimeout(timerRef.current);
    const r = await serial(() => deleteEntryAction(entryId)).catch(() => ({
      ok: false as const,
      code: "network",
      message: "Could not reach the server. Try again.",
    }));
    if (r && !r.ok) setNotice({ tone: "danger", text: errorText(r) });
  };

  // ------------------------------------------------------------------ SEO analysis (deferred so typing stays smooth)
  const publicUrl = `${publicBase}${entryPath(entry.type.urlPrefix, slug || entry.slug)}`;
  const liveUrl = `${publicBase}${wf.path}`;
  const deferredRev = useDeferredValue(docRev);
  const signals = useMemo(() => extractSeoSignals(docRef.current), [deferredRev]); // eslint-disable-line react-hooks/exhaustive-deps
  const deferredSeo = useDeferredValue(seo);
  const deferredTitle = useDeferredValue(title);
  const analysis = useMemo(
    () =>
      analyzeSeo({
        title: deferredTitle,
        seoTitle: deferredSeo.seoTitle,
        metaDescription: deferredSeo.metaDescription,
        slug,
        focusKeyword: deferredSeo.focusKeyword,
        url: publicUrl,
        siteHost,
        text: signals.text,
        wordCount: signals.wordCount,
        headings: signals.headings,
        images: signals.images,
        links: signals.links,
        robotsIndex: deferredSeo.robotsIndex,
        contentType: entry.typeKey,
      }),
    [deferredTitle, deferredSeo, slug, publicUrl, siteHost, signals, entry.typeKey],
  );

  // ------------------------------------------------------------------ render
  const blocked = saveState === "conflict";
  const archived = wf.status === "archived";
  const author = entry.author ? (entry.author.name ?? entry.author.email) : null;
  const backHref = `/dashboard/sites/${siteId}/content?type=${encodeURIComponent(entry.typeKey)}`;

  return (
    <EditorUiContext.Provider value={ui}>
      <div className="grid gap-4" data-testid="entry-editor">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-muted-fg hover:text-fg">
              <ArrowLeft className="size-4" aria-hidden />
              <span>
                {siteName} · {entry.type.name}
              </span>
            </Link>
            <StatusBadges state={wf} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "text-xs",
                saveState === "error" || saveState === "conflict" ? "text-danger" : saveState === "invalid" ? "text-warning" : "text-muted-fg",
              )}
              role="status"
              aria-live="polite"
              data-testid="save-state"
              data-state={readOnly ? "saved" : saveState}
            >
              {readOnly ? "Read only" : SAVE_LABEL[saveState]}
            </span>
            <a href={`/preview/${entryId}`} target="_blank" rel="noreferrer" className={buttonVariants("ghost", "sm")} data-testid="preview-link">
              <Eye className="size-4" aria-hidden /> Preview
            </a>
            {wf.status === "published" ? (
              <a href={liveUrl} target="_blank" rel="noreferrer" className={buttonVariants("ghost", "sm")} data-testid="live-link">
                <ExternalLink className="size-4" aria-hidden /> View live
              </a>
            ) : null}
            {wf.status === "published" && entry.canPublish ? (
              <Button variant="secondary" size="sm" onClick={unpublish} disabled={busy !== null} loading={busy === "unpublish"} data-testid="unpublish-button">
                Unpublish
              </Button>
            ) : null}
            <Button
              size="sm"
              onClick={publish}
              disabled={busy !== null || blocked || archived || !entry.canPublish}
              loading={busy === "publish"}
              data-testid="publish-button"
              {...(!entry.canPublish ? { title: "Your role cannot publish this entry. Request a review in the Publishing tab." } : {})}
            >
              <Send className="size-4" aria-hidden />
              {wf.status === "published" ? "Publish changes" : "Publish"}
            </Button>
          </div>
        </header>

        {notice ? (
          <Alert tone={notice.tone} data-testid="editor-notice">
            {notice.text}
          </Alert>
        ) : null}
        {recovery ? (
          <Alert tone="warning" title="Unsaved changes found" data-testid="draft-recovery">
            <p>
              This browser has changes to this entry from{" "}
              <time dateTime={new Date(recovery.backup.savedAt).toISOString()}>{new Date(recovery.backup.savedAt).toLocaleString()}</time> that were not saved.
              {recovery.serverChanged ? " The entry was changed elsewhere since then; restoring replaces those changes." : ""}
            </p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={restoreBackup} data-testid="draft-restore">
                Restore my changes
              </Button>
              <Button size="sm" variant="secondary" onClick={discardBackup} data-testid="draft-discard">
                Discard them
              </Button>
            </div>
          </Alert>
        ) : null}
        {saveError ? (
          <Alert tone="danger" title={saveState === "conflict" ? "Someone else changed this entry" : "Your changes are not saved"}>
            <span data-testid="save-error">{saveError}</span>
            <div className="mt-2 flex gap-2">
              {saveState === "conflict" ? (
                <Button size="sm" variant="secondary" onClick={() => window.location.reload()} data-testid="conflict-reload">
                  Reload the latest version
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => void requestSave()}>
                  Try again
                </Button>
              )}
            </div>
            {saveState === "conflict" ? <p className="mt-2 text-xs">Your changes stay in this browser. After reloading you can restore them.</p> : null}
          </Alert>
        ) : null}
        {readOnly ? <Alert tone="info">You can view this entry, but your role cannot edit it.</Alert> : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="grid min-w-0 content-start gap-3">
            <label htmlFor="entry-title" className="sr-only">
              Title
            </label>
            <input
              id="entry-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder="Title"
              disabled={readOnly}
              className="w-full rounded-md bg-transparent px-1 py-1 text-3xl font-semibold tracking-tight text-fg placeholder:text-muted-fg focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-70"
              data-testid="title-input"
            />

            {hasBody ? (
              editor ? (
                <>
                  <div className="sticky top-14 z-30 bg-bg py-1">
                    <Toolbar
                      editor={editor}
                      readOnly={readOnly}
                      mediaPanelOpen={panel?.mode === "insert" ? (panel.kind === "document" ? "attachment" : panel.kind) : null}
                      onInsert={(k) => {
                        if (
                          (k === "image" || k === "video" || k === "attachment") &&
                          panel?.mode === "insert" &&
                          (panel.kind === k || (k === "attachment" && panel.kind === "document"))
                        )
                          setPanel(null);
                        else openInsert(k, null);
                      }}
                      onLink={() => setDialog({ kind: "link", href: String(editor.getAttributes("link").href ?? "") })}
                      onImportMarkdown={() => setDialog({ kind: "markdown", at: null })}
                      onExportMarkdown={exportMarkdown}
                    />
                  </div>
                  {panel ? (
                    <MediaInsertPanel
                      key={`${panel.kind}-${panel.mode}`}
                      siteId={siteId}
                      kind={panel.kind}
                      mode={panel.mode}
                      onPick={onMediaPicked}
                      onCancel={() => setPanel(null)}
                    />
                  ) : null}
                  <NodeInspector editor={editor} readOnly={readOnly} onEditBlock={editBlock} />
                  <div className="min-h-96 rounded-lg border border-border bg-surface p-5 shadow-xs focus-within:border-primary">
                    <EditorContent editor={editor} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Counts editor={editor} />
                    <p className="text-xs text-muted-fg">Type / for blocks · Alt+Shift+↑/↓ moves a block · Ctrl+S saves</p>
                  </div>
                  <SlashMenu bridge={slashBridge} />
                </>
              ) : (
                <div className="grid gap-3" aria-busy="true">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-96 w-full" />
                </div>
              )
            ) : (
              <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-fg">
                {entry.type.name} have no body text. Edit the details in the side panel.
              </p>
            )}
          </div>

          <aside aria-label="Entry settings" className="min-w-0">
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList aria-label="Entry settings" className="w-full">
                <TabsTrigger value="document" className="flex-1" data-testid="tab-document">
                  Document
                </TabsTrigger>
                <TabsTrigger value="seo" className="flex-1" data-testid="tab-seo">
                  SEO <span className="ml-1 text-xs text-muted-fg">{analysis.score}</span>
                </TabsTrigger>
                <TabsTrigger value="publishing" className="flex-1" data-testid="tab-publishing">
                  Publishing
                </TabsTrigger>
              </TabsList>
              <TabsContent value="document" className="rounded-lg border border-border bg-surface p-4">
                <DocumentPanel
                  entryId={entryId}
                  siteId={siteId}
                  type={entry.type}
                  readOnly={readOnly}
                  published={wf.status === "published"}
                  title={title}
                  slug={slug}
                  slugError={slugError}
                  onSlug={setSlug}
                  summary={summary}
                  onSummary={setSummary}
                  featuredMediaId={featured}
                  onFeatured={setFeatured}
                  fields={rawFields}
                  fieldErrors={fieldResult.errors}
                  onField={(k, v) => setRawFields((f) => ({ ...f, [k]: v }))}
                  relations={relations}
                  relationErrors={relErrs}
                  onRelation={(k, v) => setRelations((r) => ({ ...r, [k]: v }))}
                  publicBase={publicBase}
                />
              </TabsContent>
              <TabsContent value="seo" className="rounded-lg border border-border bg-surface p-4">
                <SeoPanel
                  siteId={siteId}
                  title={title}
                  seo={seo}
                  onSeo={(patch) => setSeo((s) => ({ ...s, ...patch }))}
                  readOnly={readOnly}
                  publicUrl={publicUrl}
                  analysis={analysis}
                />
              </TabsContent>
              <TabsContent value="publishing" className="rounded-lg border border-border bg-surface p-4">
                <PublishingPanel
                  state={wf}
                  canEdit={canEdit}
                  canPublish={entry.canPublish}
                  busy={busy}
                  blocked={blocked}
                  author={author}
                  publicUrl={liveUrl}
                  previewHref={`/preview/${entryId}`}
                  historyHref={`/dashboard/entries/${entryId}/history`}
                  onPublish={publish}
                  onUnpublish={unpublish}
                  onRequestReview={async (note) => (await runWorkflow("review", () => requestReviewAction(entryId, note), "Review requested.")) !== null}
                  onRequestChanges={async (note) =>
                    (await runWorkflow("changes", () => requestChangesAction(entryId, note), "Changes requested. The author sees your note.")) !== null
                  }
                  onSchedulePublish={async (iso) =>
                    (await runWorkflow("schedule", () => schedulePublishAction(entryId, iso), "Publishing scheduled.")) !== null
                  }
                  onScheduleUnpublish={async (iso) =>
                    (await runWorkflow("schedule", () => scheduleUnpublishAction(entryId, iso), "Taking offline scheduled.")) !== null
                  }
                  onCancelSchedule={(action) => void runWorkflow("cancel", () => cancelScheduleAction(entryId, action), "Schedule cancelled.")}
                  onArchive={async () => {
                    await runWorkflow("archive", () => archiveEntryAction(entryId), "Archived.");
                  }}
                  onRestore={() => void runWorkflow("restore", () => restoreEntryAction(entryId), "Restored as a draft.")}
                  onDuplicate={() => void duplicate()}
                  onDelete={remove}
                />
              </TabsContent>
            </Tabs>
          </aside>
        </div>

        {editor ? (
          <>
            <LinkDialog
              open={dialog?.kind === "link"}
              onOpenChange={(o) => !o && setDialog(null)}
              initialHref={dialog?.kind === "link" ? dialog.href : ""}
              onSubmit={(href) => {
                const { empty } = editor.state.selection;
                if (empty && !editor.isActive("link"))
                  editor
                    .chain()
                    .focus()
                    .insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] })
                    .run();
                else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
                setDialog(null);
              }}
              onRemove={() => {
                editor.chain().focus().extendMarkRange("link").unsetLink().run();
                setDialog(null);
              }}
            />
            <EmbedDialog
              open={dialog?.kind === "embed"}
              onOpenChange={(o) => !o && setDialog(null)}
              onSubmit={(v) => {
                insertBlockNode(editor, dialog && "at" in dialog ? dialog.at : null, { type: "embed", attrs: v });
                setDialog(null);
              }}
            />
            <BlockDialog
              open={dialog?.kind === "block"}
              onOpenChange={(o) => !o && setDialog(null)}
              siteId={siteId}
              initial={dialog?.kind === "block" ? dialog.initial : null}
              onSubmit={(blockType, data) => {
                if (dialog?.kind === "block" && dialog.editPos !== null)
                  editor.chain().focus().setNodeSelection(dialog.editPos).updateAttributes("block", { data }).run();
                else insertBlockNode(editor, dialog && "at" in dialog ? dialog.at : null, { type: "block", attrs: { blockType, data } });
                setDialog(null);
              }}
            />
            <ReusableBlockDialog
              open={dialog?.kind === "reusableBlock"}
              onOpenChange={(o) => !o && setDialog(null)}
              siteId={siteId}
              blocks={reusable}
              error={reusableError}
              onReload={loadReusable}
              onPick={(blockId) => {
                insertBlockNode(editor, dialog && "at" in dialog ? dialog.at : null, { type: "reusableBlock", attrs: { blockId } });
                setDialog(null);
              }}
            />
            <MarkdownImportDialog
              open={dialog?.kind === "markdown"}
              onOpenChange={(o) => !o && setDialog(null)}
              onReplace={(doc) => {
                editor
                  .chain()
                  .focus()
                  .setContent({ type: "doc", content: doc.content as JSONContent[] })
                  .run();
                docRef.current = toDocument(editor);
                setDocRev((r) => r + 1);
                setDialog(null);
              }}
              onInsert={(doc) => {
                insertAfterCurrentBlock(editor, doc.content as JSONContent[]);
                setDialog(null);
              }}
            />
          </>
        ) : null}
      </div>
    </EditorUiContext.Provider>
  );
}
