# @nexus-cms/editor

Document model, validator, safe React renderer, Markdown conversion, SEO signal extraction and the Tiptap
editor integration for NEXUS CMS.

| Entry point                  | Contents                                                                                          | Loads Tiptap? |
| ---------------------------- | ------------------------------------------------------------------------------------------------- | ------------- |
| `@nexus-cms/editor`          | document types, `validateDocument`, `renderDocument`, embeds, highlighting, Markdown, SEO signals | no            |
| `@nexus-cms/editor/markdown` | `markdownToDocument`, `documentToMarkdown` (also re-exported from the root)                       | no            |
| `@nexus-cms/editor/tiptap`   | `createExtensions`, node extensions, block actions, slash commands                                | yes           |

Server code and the public site import only the root entry point. Keep the editor in a dynamic import so it
never reaches public page bundles.

## Document format

```json
{ "version": 1, "type": "doc", "content": [/* nodes */] }
```

Nodes are ProseMirror-style JSON: `{ type, attrs?, content?, text?, marks? }`. The version stays `1`; every
node below the original set was added without changing existing documents.

Structure:

- `doc` contains **base blocks** and **top-level blocks**.
- Base blocks: `paragraph`, `heading`, `bulletList`, `orderedList`, `blockquote`, `codeBlock`, `horizontalRule`, `image`.
- Top-level blocks (only directly under `doc`): `table`, `callout`, `embed`, `video`, `attachment`, `block`, `reusableBlock`.
- `blockquote`, `listItem`, `callout`, `tableCell` and `tableHeader` contain base blocks only. That means no nested
  callouts, no tables inside tables, lists or quotes, and no embeds, videos, attachments or blocks inside cells.
  Images are base blocks, so they are allowed in cells, lists, quotes and callouts.
- `paragraph` and `heading` contain inline content: `text` and `hardBreak`. `codeBlock` contains unmarked `text`.
  Text only appears inside these three, so table cell text is always wrapped in paragraphs.

| Node                       | Attributes (everything else is dropped)                                                                                                  | Content                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `paragraph`                | none                                                                                                                                     | inline                          |
| `heading`                  | `level`: int 1..6 (required)                                                                                                             | inline                          |
| `bulletList`               | none                                                                                                                                     | `listItem`+                     |
| `orderedList`              | `start`: int 0..100000 (omitted when 1)                                                                                                  | `listItem`+                     |
| `listItem`                 | none                                                                                                                                     | base blocks                     |
| `blockquote`               | none                                                                                                                                     | base blocks                     |
| `codeBlock`                | `language`: `/^[a-z0-9+#.-]{1,30}$/i` or null                                                                                            | text without marks              |
| `horizontalRule`           | none                                                                                                                                     | none                            |
| `hardBreak`                | none (inline only)                                                                                                                       | none                            |
| `image`                    | `assetId`: uuid; `alt`: string ≤ 300 or null; `caption`: string ≤ 300 (omitted when empty)                                               | none                            |
| `table`                    | none                                                                                                                                     | `tableRow`+                     |
| `tableRow`                 | none                                                                                                                                     | (`tableHeader` \| `tableCell`)+ |
| `tableHeader`, `tableCell` | `colspan`, `rowspan`: int 1..20 (default 1); `colwidth`: array (≤ 20) of ints 0..10000, or null                                          | base blocks (≥ 1)               |
| `callout`                  | `tone`: `info` \| `success` \| `warning` \| `danger` (default `info`)                                                                    | base blocks (≥ 1)               |
| `embed`                    | `provider`: `youtube` \| `vimeo`; `videoId`: YouTube `/^[A-Za-z0-9_-]{11}$/`, Vimeo `/^\d{1,12}$/`; `title`: string ≤ 200 (default `""`) | none                            |
| `video`                    | `assetId`: uuid; `title`: string ≤ 200 or null                                                                                           | none                            |
| `attachment`               | `assetId`: uuid; `label`: string ≤ 200 (default `""`)                                                                                    | none                            |
| `block`                    | `blockType`: `/^[a-z][a-z0-9_]{1,40}$/`; `data`: plain JSON object (see below, default `{}`)                                             | none                            |
| `reusableBlock`            | `blockId`: uuid                                                                                                                          | none                            |

Marks on `text`: `bold`, `italic`, `strike`, `underline`, `code`, `link` (`href` only: relative path, `#fragment`,
`http:`, `https:`, `mailto:`, `tel:`; at most 2048 characters, no whitespace or control characters).

Asset and block ids are lowercased on validation. Documents never contain media URLs: they are resolved at
render time.

### `block` data

`data` must be a plain object (prototype `Object.prototype` or `null`) containing only objects, arrays, strings,
finite numbers, booleans and null. Limits: nesting depth ≤ 6 (the data object is depth 1), serialized size
≤ 20000 characters. The keys `__proto__`, `constructor` and `prototype` are rejected at any depth. The stored value
is a fresh copy. `sanitizeBlockData(value)` applies the same check on its own.

### Limits

`LIMITS` holds every bound: depth 12, 10000 nodes, 500000 characters of text, plus the attribute limits above.
Callouts and tables count toward the depth and node limits like every other node.

## Validation

```ts
validateDocument(input: unknown, options?: ValidateOptions): { ok: true; value: Document } | { ok: false; errors: string[] }

interface ValidateOptions {
  validateBlock?: (blockType: string, data: unknown) =>
    | { ok: true; value: Record<string, unknown> }
    | { ok: false; error: string };
}
```

`validateDocument` is the trust boundary. Run it on save and before render. It returns a normalized copy, and
that copy is what you store. When `validateBlock` is given, it runs after the plain-JSON check for every `block`
node. Its `value` replaces the stored data after passing the plain-JSON check again. Its `error` rejects the
document, and so does a thrown exception.

Helpers: `isSafeHref`, `isUuid`, `isBlockType`, `isCalloutTone`, `extractAssetIds` (image, video and attachment
assets), `extractReusableBlockIds`, `plainText`, `wordCount`, `emptyDocument`.

## Rendering

```ts
renderDocument(doc: Document, options: RenderOptions): ReactNode

interface RenderOptions {
  resolveImage: (assetId: string) => ResolvedImage | null;
  resolveVideo?: (assetId: string) => { src: string; type?: string; poster?: string; width?: number; height?: number } | null;
  resolveFile?: (assetId: string) => { href: string; name: string; sizeBytes?: number; mimeType?: string } | null;
  renderBlock?: (blockType: string, data: Record<string, unknown>, key: string) => ReactNode;
  resolveReusableBlock?: (blockId: string) => { blockType: string; data: Record<string, unknown> } | null;
  resolveHref?: (href: string) => string;   // rewrite link targets (for example site-relative paths)
}
```

Output is built only with React elements. There is no `dangerouslySetInnerHTML` and no stored HTML. Unknown
nodes render nothing. The renderer re-checks the attributes it uses, so a document that skipped validation
still cannot produce event handlers or `javascript:` URLs. URLs returned by `resolveVideo` and `resolveFile`
must be http(s) or same-origin paths; any other URL omits the node.
`resolveHref` is applied to every `link` mark that passed the safety check; its result is checked again and the
original href is kept if the result is unsafe. The public site and the API use it to prefix site-relative links
(`/about`) with the website's base path (`/s/<org>/<site>`).

| Node            | Output                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `table`         | `<div class="nx-table-wrap"><table><tbody>…` with `<th scope="col">` / `<td>` and `colSpan`/`rowSpan` when > 1                                                                                                                                                                                                                                                                                             |
| `callout`       | `<aside class="nx-callout nx-callout-{tone}" role="note">`                                                                                                                                                                                                                                                                                                                                                 |
| `embed`         | `<div class="nx-embed nx-embed-{provider}"><div class="nx-embed-ratio"><iframe …>`. YouTube uses `https://www.youtube-nocookie.com/embed/{id}`, Vimeo uses `https://player.vimeo.com/video/{id}?dnt=1`. The iframe has `title`, `loading="lazy"`, a fixed `allow` list, `referrerPolicy="strict-origin-when-cross-origin"` and `sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"` |
| `video`         | `<figure class="nx-video"><video controls preload="metadata" playsInline src poster width height><track kind="captions"/></video><figcaption>title</figcaption></figure>`. Omitted when unresolved                                                                                                                                                                                                         |
| `attachment`    | `<p class="nx-attachment"><a href rel="noopener" download>label or file name <span class="nx-attachment-size">(1.5 KB)</span></a></p>`. `download` is set only for same-origin paths, because browsers ignore it cross-origin. Omitted when unresolved                                                                                                                                                     |
| `block`         | `renderBlock(blockType, data, key)`. Omitted without `renderBlock`                                                                                                                                                                                                                                                                                                                                         |
| `reusableBlock` | `resolveReusableBlock(id)`, then `renderBlock`. Omitted when either is missing or nothing resolves                                                                                                                                                                                                                                                                                                         |
| `codeBlock`     | Known language: `<pre><code class="hljs language-x" data-language="x">` with highlight.js `<span class>` tokens from the shared `lowlight` instance (only `span` elements and text are converted, everything else is dropped). Unknown language: `<pre><code class="language-x" data-language="x">` with plain text. No language: plain `<pre><code>`                                                      |
| `image`         | as before, plus `<figcaption>` when `caption` is set                                                                                                                                                                                                                                                                                                                                                       |

The package does not ship CSS. The embed wrapper needs a 16:9 rule, for example:

```css
.nx-embed-ratio {
  position: relative;
  aspect-ratio: 16 / 9;
}
.nx-embed-ratio iframe {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}
.nx-table-wrap {
  overflow-x: auto;
}
```

`formatBytes(n)` is exported (binary units: `1536` → `1.5 KB`).

## Embeds

`parseEmbedUrl(url)` returns `{ provider, videoId }` or `null`. Accepted forms are `youtube.com/watch?v=`,
`youtu.be/`, `youtube.com/shorts/`, `youtube.com/embed/` (also `www.`, `m.` and `youtube-nocookie.com`),
`vimeo.com/{id}` and `player.vimeo.com/video/{id}`. Other hosts, credentials, ports, non-http(s) schemes and
malformed ids return `null`. `embedPlayerSrc` and `embedCanonicalUrl` build URLs from validated ids only.

## Tiptap integration (`@nexus-cms/editor/tiptap`)

```ts
createExtensions(options?: {
  previewSrc?: (assetId: string) => string;   // editor-only image preview URL
  placeholder?: string;                       // Placeholder text
  characterLimit?: number;                    // CharacterCount limit (default LIMITS.maxTotalText)
  extend?: (name: string, ext: AnyExtension) => AnyExtension; // replace any extension, e.g. to add node views
}): AnyExtension[]
```

The set contains StarterKit's extensions (Dropcursor, Gapcursor, Link, Underline, TrailingNode, UndoRedo and
ListKeymap; `codeBlock` and `document` disabled), `NexusDocument`, `CodeBlockLowlight` (shared `lowlight`),
`MediaImage`, `Callout`, `Embed`, `Video`, `Attachment`, `ContentBlock` (node name `block`), `ReusableBlock`,
`NexusTable` (`resizable: false`), `TableRow`, `NexusTableHeader`, `NexusTableCell` (no `align` attribute),
`Placeholder`, `CharacterCount` and `BlockActions`. A test checks that the editor schema's node and mark set
equals the validator allow-list, that a document containing every node is valid in both, and that editor JSON
validates back to the same document.

> **Naming hazard.** The custom block node is named `block`, and ProseMirror resolves node names before group
> names. So `"block+"` in a content expression means "custom blocks", not "any block". All content
> expressions here are spelled out by node name (`BASE_BLOCKS`, `TOP_LEVEL_BLOCKS`). StarterKit's `blockquote`
> and `listItem` are re-declared with explicit content for this reason. New nodes must do the same.

Attaching React node views:

```ts
createExtensions({
  extend: (name, ext) =>
    name === "video"
      ? (ext as typeof Video).extend({
          addNodeView: () => ReactNodeViewRenderer(VideoView),
        })
      : ext,
});
```

Atoms render a simple placeholder element (`div[data-embed]`, `div[data-video]`, `div[data-attachment]`,
`div[data-block]`, `div[data-reusable-block]`, `aside[data-callout]`) that round-trips their attributes through
`data-*` attributes. Parse rules reject invalid ids, so pasted HTML cannot create invalid nodes.

Commands:

| Command                                                               | Notes                                                                                                    |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `setImage({ assetId, alt?, caption? })`                               |                                                                                                          |
| `setCallout({ tone? })`, `toggleCallout({ tone? })`                   | wraps the selected blocks                                                                                |
| `setEmbed({ provider, videoId, title? })`                             | returns false for invalid ids                                                                            |
| `setVideo({ assetId, title? })`, `setAttachment({ assetId, label? })` | uuid required                                                                                            |
| `insertBlock({ blockType, data? })`                                   | data must pass `sanitizeBlockData`                                                                       |
| `insertReusableBlock({ blockId })`                                    | uuid required                                                                                            |
| `moveBlockUp()`, `moveBlockDown()`                                    | moves the top-level block containing the selection. Shortcuts: Alt-Shift-ArrowUp and Alt-Shift-ArrowDown |
| `duplicateBlock()`, `deleteBlock()`                                   | act on the top-level block containing the selection                                                      |
| `insertTable(...)` etc.                                               | from @tiptap/extension-table                                                                             |

The block actions are also exported as pure transaction functions (`moveTopLevelBlock`,
`duplicateTopLevelBlock`, `deleteTopLevelBlock`), so they can be tested without a DOM.

## Slash commands

```ts
SLASH_ITEMS: readonly SlashItem[]           // { id, title, description, keywords, group, run(editor, range, ctx) }
filterSlashItems(query: string, items?): SlashItem[]  // case-insensitive on title and keywords, title prefixes first
createSlashCommand({ onRequest, render?, items? }): Extension  // @tiptap/suggestion, char "/", startOfLine false, allowSpaces false
```

Items that need input (`image`, `video`, `attachment`, `embed`, `block`, `reusableBlock`) delete the `/query`
and call `onRequest(kind, range)` instead of inserting. The host app shows a picker and then calls the matching
command. `render` is passed straight to Suggestion, and the web app renders the popup.

## Markdown

```ts
markdownToDocument(md: string): Document    // throws on > 1,000,000 chars or if the result fails validation
documentToMarkdown(doc: Document): string
```

Import uses `marked` lexer tokens (GFM) from a private `Marked` instance, so global `marked.use()` calls cannot
change parsing. The importer converts:

- headings, paragraphs, emphasis, strong, strikethrough, code spans and hard breaks
- links. Unsafe hrefs keep their text and lose the link.
- images, which cannot reference assets: they become a link to the URL with the alt text, and unsafe ones are dropped
- lists, including ordered lists with `start` and nested lists
- blockquotes
- GitHub alerts, which become callouts: NOTE, TIP and IMPORTANT map to `info`, WARNING to `warning`, CAUTION to `danger`
- fenced code with its language, and horizontal rules
- GFM tables (the header row becomes `tableHeader` cells)
- a bare YouTube or Vimeo URL alone in a paragraph, which becomes an `embed`

Tables, alerts and embeds are recognised only at the top level. Elsewhere they become paragraphs, blockquotes or
links. Raw HTML never passes through: tags are stripped, and comments and `script`/`style` contents are dropped.
Task-list checkboxes are ignored. Marks are normalized to the editor schema: `code` cannot combine with other
marks, so a code span inside a link keeps the link and loses the code mark.

Export covers every node. Tables become GFM tables, with cells flattened to inline text and the first row as the
header row. Callouts become alerts (`success` is exported as `[!TIP]`). Embeds become their canonical URL. Images
become `![alt](nexus-asset:ID)`. Video, attachment, block and reusableBlock become inert comments such as
`<!-- nexus:video assetId=… -->`, containing only validated ids or block types. Text is escaped so it parses back
literally, including URL- and email-like text, which would otherwise be autolinked.

The following are lost on export: underline, cell spans and widths, embed titles, image captions, block data,
attachment labels and empty paragraphs. Markdown → document → Markdown → document is stable for content that
Markdown can express, and the tests check this. Exported media and blocks do not survive re-import: `nexus-asset:`
image URLs are not an allowed link protocol, so images are dropped, and the `<!-- nexus:... -->` comments for
videos, attachments and blocks are removed like other HTML. A `success` callout is exported as `[!TIP]`, which
imports as `info`.

## SEO signals

```ts
extractSeoSignals(doc): {
  text: string; wordCount: number;
  headings: { level: number; text: string }[];
  images: { assetId: string; alt: string | null }[];   // blank alt reported as null
  links: { href: string; text: string }[];             // adjacent text nodes sharing a link are merged
  embeds: number; videos: number;
}
```

This is a pure function, safe to run in the browser and on the server.

## Tests

`npm test` (node:test, TypeScript through Node's type stripping) and `tsc -p .`.
