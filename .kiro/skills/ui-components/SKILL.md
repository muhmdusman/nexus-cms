---
name: ui-components
description: Build @nexus-cms/ui components, skeletons, and blocks.
---

# UI components

- `@nexus-cms/ui` is independent of the CMS: no imports from database/auth/editor.
- Radix primitives (the `radix-ui` package) + Tailwind, shadcn-style APIs. Variants are plain class maps combined with `cn` (see `button-variants.ts`); class-variance-authority is not used. Design tokens are CSS variables in `src/styles.css`; dark mode via a class managed by `ThemeProvider`.
- Every component: keyboard operable, visible focus, correct ARIA, tested with Testing Library and axe-core (Vitest, `pnpm --filter @nexus-cms/ui test`).
- Skeletons share dimensions with their component (use the same size tokens), set `aria-busy` on the container, and respect `prefers-reduced-motion`.
- Blocks (`packages/blocks`) export a `BlockDefinition` (`type`, `label`, `description`, `category`, `fields`, `schema`, `defaults`, `Render`) and are registered in `BLOCKS` in `src/registry.ts`.
