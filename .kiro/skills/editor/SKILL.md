---
name: editor
description: Build or modify the Tiptap editor, extensions, document schema, and safe renderer.
---

# Editor

Read `docs/adr/0003-editor-tiptap.md`.

- Stored format: `{ version, type: "doc", content }`. Schema and migrations live in `packages/schemas`.
- Add a block: define the Tiptap extension, its Zod node schema, the allow-list renderer entry, slash-menu item, and a test for each. Register through the extension registry; do not edit core.
- Only MIT extensions. No Pro or cloud extension without an ADR.
- Validate on save (server) and before render. Reject unknown node/mark types and unsafe URL protocols.
- Autosave writes to `content_revisions`; debounce, retry, show saved/failed state accessibly.
- Keep the editor in dynamic imports; it must not appear in public page bundles.
