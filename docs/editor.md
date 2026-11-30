# Editor

The entry editor is at `/dashboard/entries/<entryId>`. It is built on Tiptap ([ADR-0003](adr/0003-editor-tiptap.md)). The document format, validator, renderer, Tiptap extensions and Markdown conversion are in `@nexus-cms/editor` (`packages/editor`, see its [README](../packages/editor/README.md)). The dashboard UI is in `apps/web/src/components/editor`.

Documents are stored as JSON, never as HTML. The server validates every document against an allow-list on save and on read, and public pages render it with React.

## Document schema v1

```json
{ "version": 1, "type": "doc", "content": [ ... ] }
```

### Nodes

Base blocks, allowed at the top level and inside quotes, list items, callouts and table cells:

| Node                        | Attributes                                                                |
| --------------------------- | ------------------------------------------------------------------------- |
| `paragraph`                 | none                                                                      |
| `heading`                   | `level` 1-6                                                               |
| `bulletList`, `orderedList` | `orderedList.start` 0-100000 (omitted when 1). Children: `listItem` only. |
| `listItem`                  | none                                                                      |
| `blockquote`                | none                                                                      |
| `codeBlock`                 | `language` (`^[a-z0-9+#.-]{1,30}$`, optional). Text only, no marks.       |
| `horizontalRule`            | none                                                                      |
| `image`                     | `assetId` (uuid), `alt` (≤ 300 or null), `caption` (≤ 300, optional)      |

Top-level-only nodes:

| Node                                               | Attributes                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `table` → `tableRow` → `tableCell` / `tableHeader` | cells: `colspan`, `rowspan` 1-20; `colwidth`                                          |
| `callout`                                          | `tone`: `info`, `success`, `warning` or `danger` (default `info`)                     |
| `embed`                                            | `provider` `youtube` or `vimeo`, `videoId`, `title` (≤ 200)                           |
| `video`                                            | `assetId` (uuid of an uploaded video), `title` (≤ 200 or null)                        |
| `attachment`                                       | `assetId` (uuid of an uploaded PDF), `label` (≤ 200)                                  |
| `block`                                            | `blockType` (`^[a-z][a-z0-9_]{1,40}$`), `data` (validated against the block registry) |
| `reusableBlock`                                    | `blockId` (uuid of a reusable block)                                                  |

Inline content: `text` and `hardBreak`, inside `paragraph`, `heading` and (text only) `codeBlock`.

### Marks

`bold`, `italic`, `strike`, `underline`, `code`, `link`. Only `link` has an attribute, `href`. A link must be at most 2048 characters with no spaces or control characters, and be `#anchor`, a `/path` (not `//`), or an `http:`, `https:`, `mailto:` or `tel:` URL. External links render with `rel="noopener noreferrer nofollow ugc"`.

A `/path` link is relative to the website, not to the app. The public site renders `/about` as `/s/<org>/<site>/about`, and the API's `html` uses the absolute URL `${NEXUS_APP_URL}/s/<org>/<site>/about`. The same applies to link fields in blocks. This is done at render time through the `resolveHref` option of `renderDocument` (and `resolveHref` in the block render context); the stored document keeps `/about`.

### Limits

| Limit         | Value                                                                 |
| ------------- | --------------------------------------------------------------------- |
| Nesting depth | 12                                                                    |
| Nodes         | 10,000                                                                |
| Total text    | 500,000 characters                                                    |
| Block `data`  | 20,000 characters serialized, nesting depth 6, plain JSON values only |

A document that breaks a rule is refused on save with up to 20 messages in the form `<path>: <problem>`, for example `content.3: more than 10000 nodes`. Unknown attributes are dropped.

## Toolbar

From left to right:

- Undo, Redo
- Bold, Italic, Underline, Strikethrough, Inline code, Link (opens a link dialog)
- Paragraph, Heading 2, Heading 3, Heading 4
- Bulleted list, Numbered list, Quote, Code block, Divider
- Callout menu: wrap in (or change to) Info, Success, Warning, Danger; Remove callout
- Insert image, Insert video, Insert file (open the media picker)
- Embed YouTube or Vimeo
- Insert table (3 × 3 with a header row)
- Insert block, Insert reusable block
- Move block up, Move block down, Duplicate block, Delete block
- Markdown menu: Import Markdown…, Download as Markdown

Context controls:

- In a table: Row above, Row below, Delete row, Column left, Column right, Delete column, Toggle header row, Toggle header column, Delete table.
- In a code block: a **Code language** select (Auto / none, plaintext, javascript, typescript, json, html, xml, css, scss, bash, shell, python, go, rust, java, kotlin, csharp, cpp, c, php, ruby, swift, sql, yaml, markdown, diff, graphql).
- With a node selected: alt text and caption for images, a title for embeds and videos, link text for files, **Edit block settings** for blocks, and **Remove**.

The toolbar and slash menu offer headings 2-4. Level 1 is the entry title. Markdown import keeps other levels.

Under the editor: "Type / for blocks · Alt+Shift+↑/↓ moves a block · Ctrl+S saves", and a word and character count.

## Slash commands

Type `/` anywhere to open the menu, then keep typing to filter by title or keyword.

| Group    | Command                                                        | Inserts                         |
| -------- | -------------------------------------------------------------- | ------------------------------- |
| Text     | Text                                                           | paragraph                       |
| Text     | Heading 2, Heading 3, Heading 4                                | heading                         |
| Text     | Quote                                                          | blockquote                      |
| Text     | Code block                                                     | code block                      |
| Lists    | Bulleted list, Numbered list                                   | list                            |
| Blocks   | Divider                                                        | horizontal rule                 |
| Blocks   | Table                                                          | 3 × 3 table with a header row   |
| Blocks   | Info callout, Success callout, Warning callout, Danger callout | callout                         |
| Media    | Image                                                          | opens the media picker (images) |
| Media    | Video                                                          | opens the media picker (videos) |
| Media    | File                                                           | opens the media picker (PDFs)   |
| Media    | Embed video                                                    | opens the embed dialog          |
| Advanced | Custom block                                                   | opens the block dialog          |
| Advanced | Reusable block                                                 | opens the reusable block dialog |

Menu keys: ↑ and ↓ move, Enter or Tab inserts, Escape closes.

## Keyboard shortcuts

Custom shortcuts:

| Keys                      | Action                                            |
| ------------------------- | ------------------------------------------------- |
| Ctrl/Cmd+S                | Save now                                          |
| Ctrl/Cmd+K                | Insert or edit a link (when the editor has focus) |
| Alt+Shift+↑ / Alt+Shift+↓ | Move the current top-level block up or down       |

Tiptap's standard shortcuts also work, for example Ctrl/Cmd+B (bold), Ctrl/Cmd+I (italic), Ctrl/Cmd+U (underline), Ctrl/Cmd+Z (undo), Ctrl/Cmd+Shift+Z (redo), and Markdown-style input rules such as `## ` for a heading or `- ` for a list. The toolbar tooltips say "Ctrl" on every platform.

## Media in documents

- **Images** come from the media library. The picker lists only processed (`READY`) files, and you can upload from it.
- **Videos** must be uploaded and processed (H.264 MP4 with a poster). See [Media](media.md).
- **Files** are PDFs, rendered as a download link with the file size.
- Publishing waits until every referenced asset is `READY` (see [Content](content.md#workflow)).

## Embeds

Only YouTube and Vimeo. The embed dialog accepts:

- YouTube: `youtube.com/watch?v=ID`, `youtube.com/shorts/ID`, `youtube.com/embed/ID`, `youtu.be/ID`, also on `www.`, `m.` and `youtube-nocookie.com`. The id must be 11 characters.
- Vimeo: `vimeo.com/ID`, `player.vimeo.com/video/ID` (1-12 digits).

URLs with credentials, ports or other paths are refused. Only the provider and id are stored. Public pages render an iframe with:

- `src` `https://www.youtube-nocookie.com/embed/<id>` or `https://player.vimeo.com/video/<id>?dnt=1`
- `loading="lazy"`, `referrerpolicy="strict-origin-when-cross-origin"`
- `sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"`

The Content-Security-Policy allows frames only from these two hosts.

## Blocks

- **Insert block** opens a dialog listing the 12 block types of `@nexus-cms/blocks`. The block's settings form is generated from its field definitions, and the data is validated before insertion ("Check the block settings"). Double-click a block, or use **Edit block settings**, to change it later. The type cannot change.
- **Insert reusable block** lists the website's reusable blocks with their usage count. The editor shows a preview and an **Edit shared block** link. Editing the shared block changes every page that uses it.

See [Content](content.md#reusable-blocks) and [Customization](customization.md#adding-a-block-type).

## Markdown import and export

`markdownToDocument` and `documentToMarkdown` in `@nexus-cms/editor/markdown` run on the server and in the browser without a DOM.

**Import** (Markdown menu → Import Markdown…): paste text or choose a `.md` file, then **Insert after current block** or **Replace document** (asks for confirmation; Ctrl+Z undoes it). GitHub-flavored Markdown is supported:

- headings, paragraphs, bold, italic, strikethrough, inline code, links, line breaks
- bulleted and numbered lists, block quotes, fenced code with a language, horizontal rules, tables
- GitHub alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]` become info callouts, `[!WARNING]` warning, `[!CAUTION]` danger)
- a YouTube or Vimeo URL alone on a line becomes an embed

Raw HTML is removed (its text is kept). Images become links, because they are not in the media library. Unsafe links keep their text without the link. Input is limited to 1,000,000 characters.

**Export** (Download as Markdown) saves `<slug>.md`. Images become `![alt](nexus-asset:<id>)`, embeds become their canonical URL, callouts become GitHub alerts, and videos, files and blocks become HTML comments such as `<!-- nexus:video assetId=... -->`. Underline, table cell spans and widths, embed titles, image captions, block data and file labels are lost. Re-importing an export does not restore images, videos, files or blocks.

## Saving, conflicts and draft recovery

### Autosave

Every change marks the entry as having unsaved changes and saves 1.5 seconds after you stop typing. Ctrl/Cmd+S saves immediately. The status next to the title shows:

| Status                           | Meaning                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| All changes saved                | Nothing pending                                                                           |
| Unsaved changes                  | Waiting to save                                                                           |
| Saving…                          | Request in flight                                                                         |
| Saved, except fields with errors | Everything valid was saved; fix the marked fields (for example a taken address)           |
| Not saved                        | The save failed. "Try again" retries. Network errors retry automatically after 5 seconds. |
| Out of date                      | Conflict, see below                                                                       |
| Read only                        | You cannot edit this entry                                                                |

The browser warns before you leave the page with unsaved changes.

### Conflicts

Each save sends the `updatedAt` value the editor last received. The server locks the entry and refuses the save if the stored value differs, so two people cannot overwrite each other silently. The editor then shows **Someone else changed this entry** ("This entry was changed somewhere else. Reload to see the latest version.") with **Reload the latest version**. Autosave and publishing stop until you reload. Your changes stay in the browser and are offered after the reload.

### Draft recovery

Every change is also written to `localStorage` under `nexus:draft:<entryId>:<updatedAt>`. The backup is removed after a complete save, on discard, when the entry is deleted, and when a revision is restored.

When you open an entry that has a backup that differs from the server copy, the editor shows **Unsaved changes found** with **Restore my changes** and **Discard them**. If the entry changed on the server after the backup was taken, the prompt says that restoring replaces those changes. Restored changes are saved right away.

## SEO panel

The editor's SEO panel holds the SEO title, meta description, focus keyword, canonical URL, noindex and nofollow switches and a social image, shows a search result preview, and runs the SEO analyzer on the current content. See [SEO](seo.md#analyzer).
