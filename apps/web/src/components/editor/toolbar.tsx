"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Bold,
  ChevronDown,
  Code,
  Code2,
  Copy,
  Download,
  FileText,
  Film,
  Heading2,
  Heading3,
  Heading4,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  MessageSquareWarning,
  Minus,
  MonitorPlay,
  Pilcrow,
  Quote,
  Redo2,
  Repeat2,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline,
  Undo2,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { CALLOUT_TONES, CODE_LANGUAGE_PATTERN, type CalloutTone } from "@nexus-cms/editor";
import { getBlock } from "@nexus-cms/blocks";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Label,
  cn,
} from "@nexus-cms/ui";

export type InsertKind = "image" | "video" | "attachment" | "embed" | "block" | "reusableBlock";

const CODE_LANGUAGES = [
  "plaintext",
  "javascript",
  "typescript",
  "json",
  "html",
  "xml",
  "css",
  "scss",
  "bash",
  "shell",
  "python",
  "go",
  "rust",
  "java",
  "kotlin",
  "csharp",
  "cpp",
  "c",
  "php",
  "ruby",
  "swift",
  "sql",
  "yaml",
  "markdown",
  "diff",
  "graphql",
];
const TONE_LABEL: Record<CalloutTone, string> = { info: "Info", success: "Success", warning: "Warning", danger: "Danger" };

function ToolButton({
  label,
  icon: Icon,
  active,
  disabled,
  onClick,
  testId,
  shortcut,
}: {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
  shortcut?: string;
}) {
  const title = shortcut ? `${label} (${shortcut})` : label;
  return (
    <button
      type="button"
      title={title}
      aria-label={label}
      {...(active !== undefined ? { "aria-pressed": active } : {})}
      disabled={disabled}
      onClick={onClick}
      {...(testId ? { "data-testid": testId } : {})}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md text-fg hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40",
        active && "bg-primary/15 text-primary",
      )}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px bg-border" aria-hidden />;

function MenuButton({
  label,
  icon: Icon,
  children,
  testId,
  active,
}: {
  label: string;
  icon: LucideIcon;
  children: React.ReactNode;
  testId?: string;
  active?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          {...(testId ? { "data-testid": testId } : {})}
          className={cn(
            "inline-flex h-8 items-center gap-0.5 rounded-md px-1.5 text-fg hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
            active && "bg-primary/15 text-primary",
          )}
        >
          <Icon className="size-4" aria-hidden />
          <ChevronDown className="size-3" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface ToolbarProps {
  editor: Editor;
  readOnly: boolean;
  onInsert: (kind: InsertKind) => void;
  onLink: () => void;
  onImportMarkdown: () => void;
  onExportMarkdown: () => void;
  mediaPanelOpen: InsertKind | null;
}

/** Formatting, insertion and block controls. Every button runs a real editor command. */
export function Toolbar({ editor, readOnly, onInsert, onLink, onImportMarkdown, onExportMarkdown, mediaPanelOpen }: ToolbarProps) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      paragraph: e.isActive("paragraph"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      h4: e.isActive("heading", { level: 4 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      codeLanguage: e.isActive("codeBlock") ? String(e.getAttributes("codeBlock").language ?? "") : "",
      callout: e.isActive("callout"),
      calloutTone: e.isActive("callout") ? String(e.getAttributes("callout").tone ?? "info") : "",
      link: e.isActive("link"),
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      canUp: e.can().moveBlockUp(),
      canDown: e.can().moveBlockDown(),
      canDuplicate: e.can().duplicateBlock(),
      canDelete: e.can().deleteBlock(),
      canTable: e.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    }),
  });
  const c = () => editor.chain().focus();
  const disabled = readOnly;

  return (
    <div className="grid gap-1">
      <div
        role="toolbar"
        aria-label="Formatting and blocks"
        className="flex flex-wrap items-center gap-0.5 rounded-md border border-border bg-surface p-1"
        data-testid="editor-toolbar"
      >
        <ToolButton label="Undo" icon={Undo2} disabled={disabled || !s.canUndo} onClick={() => c().undo().run()} shortcut="Ctrl+Z" testId="tool-undo" />
        <ToolButton label="Redo" icon={Redo2} disabled={disabled || !s.canRedo} onClick={() => c().redo().run()} shortcut="Ctrl+Shift+Z" testId="tool-redo" />
        <Sep />
        <ToolButton label="Bold" icon={Bold} active={s.bold} disabled={disabled} onClick={() => c().toggleBold().run()} shortcut="Ctrl+B" testId="tool-bold" />
        <ToolButton
          label="Italic"
          icon={Italic}
          active={s.italic}
          disabled={disabled}
          onClick={() => c().toggleItalic().run()}
          shortcut="Ctrl+I"
          testId="tool-italic"
        />
        <ToolButton
          label="Underline"
          icon={Underline}
          active={s.underline}
          disabled={disabled}
          onClick={() => c().toggleUnderline().run()}
          shortcut="Ctrl+U"
          testId="tool-underline"
        />
        <ToolButton
          label="Strikethrough"
          icon={Strikethrough}
          active={s.strike}
          disabled={disabled}
          onClick={() => c().toggleStrike().run()}
          testId="tool-strike"
        />
        <ToolButton label="Inline code" icon={Code} active={s.code} disabled={disabled} onClick={() => c().toggleCode().run()} testId="tool-code" />
        <ToolButton label="Link" icon={Link2} active={s.link} disabled={disabled} onClick={onLink} shortcut="Ctrl+K" testId="tool-link" />
        <Sep />
        <ToolButton
          label="Paragraph"
          icon={Pilcrow}
          active={s.paragraph}
          disabled={disabled}
          onClick={() => c().setParagraph().run()}
          testId="tool-paragraph"
        />
        <ToolButton
          label="Heading 2"
          icon={Heading2}
          active={s.h2}
          disabled={disabled}
          onClick={() => c().toggleHeading({ level: 2 }).run()}
          testId="tool-h2"
        />
        <ToolButton
          label="Heading 3"
          icon={Heading3}
          active={s.h3}
          disabled={disabled}
          onClick={() => c().toggleHeading({ level: 3 }).run()}
          testId="tool-h3"
        />
        <ToolButton
          label="Heading 4"
          icon={Heading4}
          active={s.h4}
          disabled={disabled}
          onClick={() => c().toggleHeading({ level: 4 }).run()}
          testId="tool-h4"
        />
        <ToolButton
          label="Bulleted list"
          icon={List}
          active={s.bullet}
          disabled={disabled}
          onClick={() => c().toggleBulletList().run()}
          testId="tool-bullet-list"
        />
        <ToolButton
          label="Numbered list"
          icon={ListOrdered}
          active={s.ordered}
          disabled={disabled}
          onClick={() => c().toggleOrderedList().run()}
          testId="tool-ordered-list"
        />
        <ToolButton label="Quote" icon={Quote} active={s.quote} disabled={disabled} onClick={() => c().toggleBlockquote().run()} testId="tool-quote" />
        <ToolButton
          label="Code block"
          icon={Code2}
          active={s.codeBlock}
          disabled={disabled}
          onClick={() => c().toggleCodeBlock().run()}
          testId="tool-code-block"
        />
        <ToolButton label="Divider" icon={Minus} disabled={disabled} onClick={() => c().setHorizontalRule().run()} testId="tool-divider" />
        {!disabled ? (
          <MenuButton label="Callout" icon={MessageSquareWarning} testId="tool-callout" active={s.callout}>
            <DropdownMenuLabel>{s.callout ? "Change callout" : "Wrap in a callout"}</DropdownMenuLabel>
            {CALLOUT_TONES.map((tone) => (
              <DropdownMenuItem
                key={tone}
                onSelect={() => {
                  if (s.callout) c().updateAttributes("callout", { tone }).run();
                  else c().setCallout({ tone }).run();
                }}
              >
                <span
                  className={cn(
                    "size-2.5 rounded-full",
                    tone === "info" ? "bg-primary" : tone === "success" ? "bg-success" : tone === "warning" ? "bg-warning" : "bg-danger",
                  )}
                  aria-hidden
                />
                {TONE_LABEL[tone]}
                {s.calloutTone === tone ? " (current)" : ""}
              </DropdownMenuItem>
            ))}
            {s.callout ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => c().lift("callout").run()}>Remove callout</DropdownMenuItem>
              </>
            ) : null}
          </MenuButton>
        ) : null}
        <Sep />
        <ToolButton
          label="Insert image"
          icon={ImagePlus}
          active={mediaPanelOpen === "image"}
          disabled={disabled}
          onClick={() => onInsert("image")}
          testId="tool-image"
        />
        <ToolButton
          label="Insert video"
          icon={Film}
          active={mediaPanelOpen === "video"}
          disabled={disabled}
          onClick={() => onInsert("video")}
          testId="tool-video"
        />
        <ToolButton
          label="Insert file"
          icon={FileText}
          active={mediaPanelOpen === "attachment"}
          disabled={disabled}
          onClick={() => onInsert("attachment")}
          testId="tool-attachment"
        />
        <ToolButton label="Embed YouTube or Vimeo" icon={MonitorPlay} disabled={disabled} onClick={() => onInsert("embed")} testId="tool-embed" />
        <ToolButton
          label="Insert table"
          icon={TableIcon}
          disabled={disabled || !s.canTable}
          onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          testId="tool-table"
        />
        <ToolButton label="Insert block" icon={Blocks} disabled={disabled} onClick={() => onInsert("block")} testId="tool-block" />
        <ToolButton label="Insert reusable block" icon={Repeat2} disabled={disabled} onClick={() => onInsert("reusableBlock")} testId="tool-reusable-block" />
        <Sep />
        <ToolButton
          label="Move block up"
          icon={ArrowUp}
          disabled={disabled || !s.canUp}
          onClick={() => c().moveBlockUp().run()}
          shortcut="Alt+Shift+↑"
          testId="tool-block-up"
        />
        <ToolButton
          label="Move block down"
          icon={ArrowDown}
          disabled={disabled || !s.canDown}
          onClick={() => c().moveBlockDown().run()}
          shortcut="Alt+Shift+↓"
          testId="tool-block-down"
        />
        <ToolButton
          label="Duplicate block"
          icon={Copy}
          disabled={disabled || !s.canDuplicate}
          onClick={() => c().duplicateBlock().run()}
          testId="tool-block-duplicate"
        />
        <ToolButton label="Delete block" icon={Trash2} disabled={disabled || !s.canDelete} onClick={() => c().deleteBlock().run()} testId="tool-block-delete" />
        <Sep />
        <MenuButton label="Markdown" icon={FileText} testId="tool-markdown">
          {!disabled ? (
            <DropdownMenuItem onSelect={onImportMarkdown}>
              <Upload aria-hidden /> Import Markdown…
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={onExportMarkdown}>
            <Download aria-hidden /> Download as Markdown
          </DropdownMenuItem>
        </MenuButton>
      </div>

      {s.table && !disabled ? (
        <div
          role="toolbar"
          aria-label="Table"
          className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-surface-2 p-1 text-xs"
          data-testid="table-toolbar"
        >
          <span className="px-1 font-medium text-muted-fg">Table</span>
          <TableButton label="Row above" onClick={() => c().addRowBefore().run()} />
          <TableButton label="Row below" onClick={() => c().addRowAfter().run()} />
          <TableButton label="Delete row" onClick={() => c().deleteRow().run()} />
          <TableButton label="Column left" onClick={() => c().addColumnBefore().run()} />
          <TableButton label="Column right" onClick={() => c().addColumnAfter().run()} />
          <TableButton label="Delete column" onClick={() => c().deleteColumn().run()} />
          <TableButton label="Toggle header row" onClick={() => c().toggleHeaderRow().run()} />
          <TableButton label="Toggle header column" onClick={() => c().toggleHeaderColumn().run()} />
          <TableButton label="Delete table" tone="danger" onClick={() => c().deleteTable().run()} />
        </div>
      ) : null}

      {s.codeBlock && !disabled ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 p-1 px-2 text-xs">
          <Label htmlFor="code-language" className="text-xs">
            Code language
          </Label>
          <select
            id="code-language"
            className="h-7 rounded-sm border border-border bg-bg px-1 text-xs text-fg"
            value={CODE_LANGUAGES.includes(s.codeLanguage) || s.codeLanguage === "" ? s.codeLanguage : "__other"}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__other") return;
              editor
                .chain()
                .updateAttributes("codeBlock", { language: v === "" || !CODE_LANGUAGE_PATTERN.test(v) ? null : v })
                .run();
            }}
          >
            <option value="">Auto / none</option>
            {CODE_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
            {!CODE_LANGUAGES.includes(s.codeLanguage) && s.codeLanguage !== "" ? <option value="__other">{s.codeLanguage}</option> : null}
          </select>
        </div>
      ) : null}
    </div>
  );
}

function TableButton({ label, onClick, tone }: { label: string; onClick: () => void; tone?: "danger" }) {
  return (
    <Button variant="ghost" size="sm" className={cn("h-7 px-2 text-xs", tone === "danger" && "text-danger")} onClick={onClick}>
      {label}
    </Button>
  );
}

/** Settings of the selected media/embed/block node (alt text, caption, title, label). */
export function NodeInspector({ editor, readOnly, onEditBlock }: { editor: Editor; readOnly: boolean; onEditBlock: (pos: number) => void }) {
  const sel = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { selection } = e.state;
      if (!(selection instanceof NodeSelection)) return null;
      const n = selection.node;
      return { type: n.type.name, attrs: n.attrs as Record<string, unknown>, pos: selection.from };
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  if (!sel || readOnly) return null;
  const set = (attrs: Record<string, unknown>) => editor.chain().updateAttributes(sel.type, attrs).run();
  const str = (k: string) => (typeof sel.attrs[k] === "string" ? (sel.attrs[k] as string) : "");

  let body: React.ReactNode = null;
  if (sel.type === "image") {
    body = (
      <>
        <div className="grid flex-1 gap-1">
          <Label htmlFor="image-alt">Alt text</Label>
          <Input
            id="image-alt"
            value={str("alt")}
            onChange={(e) => set({ alt: e.target.value.slice(0, 300) || null })}
            maxLength={300}
            placeholder="Describe the image for people who cannot see it"
            data-testid="image-alt"
          />
        </div>
        <div className="grid flex-1 gap-1">
          <Label htmlFor="image-caption">Caption</Label>
          <Input
            id="image-caption"
            value={str("caption")}
            onChange={(e) => set({ caption: e.target.value.slice(0, 300) || null })}
            maxLength={300}
            placeholder="Optional caption shown below the image"
            data-testid="image-caption"
          />
        </div>
      </>
    );
  } else if (sel.type === "embed") {
    body = (
      <div className="grid flex-1 gap-1">
        <Label htmlFor="embed-title">Video title</Label>
        <Input
          id="embed-title"
          value={str("title")}
          onChange={(e) => set({ title: e.target.value.slice(0, 200) })}
          maxLength={200}
          placeholder="Describes the video for screen readers"
        />
      </div>
    );
  } else if (sel.type === "video") {
    body = (
      <div className="grid flex-1 gap-1">
        <Label htmlFor="video-title">Video title</Label>
        <Input
          id="video-title"
          value={str("title")}
          onChange={(e) => set({ title: e.target.value.slice(0, 200) || null })}
          maxLength={200}
          placeholder="Shown as the caption"
        />
      </div>
    );
  } else if (sel.type === "attachment") {
    body = (
      <div className="grid flex-1 gap-1">
        <Label htmlFor="attachment-label">Link text</Label>
        <Input
          id="attachment-label"
          value={str("label")}
          onChange={(e) => set({ label: e.target.value.slice(0, 200) })}
          maxLength={200}
          placeholder="Defaults to the file name"
        />
      </div>
    );
  } else if (sel.type === "block") {
    const def = getBlock(str("blockType"));
    body = (
      <div className="flex flex-1 items-center justify-between gap-3">
        <span className="text-sm">{def?.label ?? str("blockType")} block</span>
        <Button size="sm" variant="secondary" onClick={() => onEditBlock(sel.pos)}>
          Edit block settings
        </Button>
      </div>
    );
  } else return null;

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-surface-2 p-3" data-testid="node-inspector">
      {body}
      <Button size="sm" variant="ghost" className="text-danger" onClick={() => editor.chain().focus().deleteSelection().run()}>
        <Trash2 className="size-4" aria-hidden /> Remove
      </Button>
    </div>
  );
}
