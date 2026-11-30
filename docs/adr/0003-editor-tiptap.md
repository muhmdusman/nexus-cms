# ADR-0003: Editor framework is Tiptap

Status: Accepted (2026-11-29), subject to a license audit at install time

## Context

Required: slash menu, floating toolbar, tables, nested lists, callouts, code highlighting, drag handles, custom blocks, Markdown shortcuts and import/export, autosave, undo/redo, a versioned JSON document, and a plugin architecture. Candidates: Tiptap (headless, built on ProseMirror) and Lexical (Meta).

| Criterion                                    | Tiptap                                                            | Lexical                                 |
| -------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------- |
| Table, list, code block, link, image         | Official extensions                                               | Official nodes/plugins, more assembly   |
| Slash menu, drag handle, Markdown shortcuts  | Open-source extensions or small custom code                       | Examples exist, more custom code        |
| Custom block with React UI                   | `ReactNodeViewRenderer`, well documented                          | Decorator nodes, workable               |
| Document model                               | ProseMirror JSON, stable and schema-driven                        | JSON state tied to Lexical node classes |
| Server-side rendering/validation without DOM | `generateHTML`/`generateJSON` and ProseMirror schema work in Node | Headless mode exists, less common       |
| Collaboration later                          | Yjs integration                                                   | Yjs integration                         |
| License                                      | MIT core; some features are paid cloud/Pro                        | MIT                                     |

## Decision

Tiptap, using only MIT-licensed open-source extensions. Wrap it in `@nexus-cms/editor` with an extension registry so blocks plug in. Any Pro/cloud extension requires a new ADR (open-source distribution must not require a paid key).

The persisted format is our own envelope, not raw editor state:

```json
{ "version": 1, "type": "doc", "content": [ ... ProseMirror JSON ... ] }
```

validated by a Zod schema with an allow-list of node and mark types, URL protocol allow-list (`http`, `https`, `mailto`, `tel`), and size/depth limits. Rendering to HTML goes through the same allow-list, never `dangerouslySetInnerHTML` on stored HTML.

## Consequences

Smaller custom code than Lexical for our feature list. We depend on ProseMirror's schema semantics; migrations between document versions are explicit functions in `@nexus-cms/schemas`.

Sources: [Tiptap docs](https://tiptap.dev/docs), [Liveblocks framework comparison](https://liveblocks.io/blog/which-rich-text-editor-framework-should-you-choose-in-2025). The comparison reflects documented capabilities and my judgement; no prototype was built.
