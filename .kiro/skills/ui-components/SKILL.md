---
name: ui-components
description: Build @nexus-cms/ui components, skeletons, and blocks.
---

# UI components

- `@nexus-cms/ui` is independent of the CMS: no imports from database/auth/editor.
- Radix primitives + Tailwind + class-variance-authority, shadcn conventions. Design tokens as CSS variables; dark mode via a class.
- Every component: keyboard operable, visible focus, correct ARIA, tested with Testing Library and axe.
- Skeletons share dimensions with their component (use the same size tokens), set `aria-busy` on the container, and respect `prefers-reduced-motion`.
- Blocks export `{ schema, Render, editorConfig }` and are registered through the blocks registry.
