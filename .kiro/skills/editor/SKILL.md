---
name: editor
description: Build or modify the Tiptap editor, extensions, document schema, and safe renderer.
---

# Editor

Read `docs/adr/0003-editor-tiptap.md` and `docs/editor.md`.

- Stored format: `{ version: 1, type: "doc", content }` (`DOCUMENT_VERSION`). The validator is in `packages/editor/src/document.ts`, the safe renderer in `render.ts`, Tiptap extensions in `extensions.ts` and `tiptap.ts`, Markdown in `markdown.ts`.
- Add a node or mark: the Tiptap extension, the validator rule, the renderer entry, a slash-menu item (`slash.ts`) if insertable, and tests. The validator and Tiptap schema are separate definitions; add the new node to the agreement test ("Tiptap schema agrees with the validator", `packages/editor/test/render-nodes.test.ts`).
- Add a content or marketing block: no editor code. Add a `BlockDefinition` in `packages/blocks/src/blocks/`, register it in `BLOCKS` (`packages/blocks/src/registry.ts`), and add sample data to the shared block tests (see `docs/customization.md#adding-a-block-type`).
- Only MIT extensions. No Pro or cloud extension without an ADR.
- Validate on save (server) and before render. Reject unknown node/mark types and unsafe URL protocols.
- Saves write a row to `content_revisions` (`packages/content/src/entries.ts`) and are refused when `updatedAt` no longer matches (conflict detection). The UI debounces, retries, keeps a local draft backup and shows saved/failed state accessibly.
- Tiptap must not reach public page bundles. Only dashboard code (`apps/web/src/components/editor`) imports `@nexus-cms/editor/tiptap`; public pages and the API use `@nexus-cms/editor`, which has no Tiptap code.
