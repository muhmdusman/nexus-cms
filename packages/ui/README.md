# @nexus-cms/ui

Accessible React 19 components and design tokens for the NEXUS CMS admin and sites. Built on Radix UI primitives (`radix-ui` umbrella package), Lucide icons and Tailwind CSS v4 utility classes. No CMS dependencies.

## Installation

The package ships TypeScript source (`exports` point at `src/`). In the web app:

```css
/* app/globals.css */
@import "tailwindcss";
@import "@nexus-cms/ui/styles.css";

/* Let Tailwind see the classes used inside the packages (paths relative to this file). */
@source "../../../packages/ui/src";
@source "../../../packages/blocks/src";
```

`styles.css` defines the `--nx-*` tokens for light (`:root`) and dark (`.dark`), a Tailwind `@theme inline` mapping, `@custom-variant dark` (class-based dark mode), keyframes and the skeleton shimmer.

If you use Next.js, add the package to `transpilePackages` (it is TypeScript source).

### Theme without a flash

```tsx
import { ThemeProvider, Toaster, themeInitScript } from "@nexus-cms/ui";

<html lang="en" suppressHydrationWarning>
  <head>
    <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeInitScript }} />
  </head>
  <body>
    <ThemeProvider>
      {children}
      <Toaster />
    </ThemeProvider>
  </body>
</html>;
```

## Server and client components

Files that use hooks or Radix start with `"use client"`. These are server-safe (no directive) and can be used in React Server Components, including function props: `cn`, `buttonVariants`, `Field`, `Input`, `Textarea`, `Select`, `Card*`, `Badge`, `Alert`, `Table*`, `Pagination` (takes `hrefForPage`), `Breadcrumbs`, `EmptyState`, `Spinner`, all skeletons, `PageHeader`, `Sidebar`, `Footer`, `themeInitScript`, `toast` (the function; it needs a mounted `Toaster` on the client).

## Tokens

| Token                              | Tailwind class                  | Use                                |
| ---------------------------------- | ------------------------------- | ---------------------------------- |
| `--nx-bg` / `--nx-fg`              | `bg-bg`, `text-fg`              | page background, main text         |
| `--nx-muted` / `--nx-muted-fg`     | `bg-muted`, `text-muted-fg`     | subtle backgrounds, secondary text |
| `--nx-surface`, `--nx-surface-2`   | `bg-surface`, `bg-surface-2`    | cards, popovers, hover rows        |
| `--nx-border`                      | `border-border`                 | borders                            |
| `--nx-primary` / `--nx-primary-fg` | `bg-primary`, `text-primary-fg` | primary actions, links             |
| `--nx-danger` / `--nx-danger-fg`   | `bg-danger`, `text-danger-fg`   | destructive actions, errors        |
| `--nx-success`, `--nx-warning`     | `text-success`, `text-warning`  | status                             |
| `--nx-ring`                        | `ring-ring`                     | focus rings                        |
| `--nx-radius`                      | `rounded-sm/md/lg/xl`           | derived radii (`lg` = radius)      |

Tests check that every text pair (fg/bg, muted-fg/muted, primary-fg/primary, danger-fg/danger, primary/success/warning/danger on bg) has a contrast ratio of at least 4.5:1 in both modes. Change tokens by overriding the variables after the import.

## Components

All components accept `className` (appended; `cn` does not resolve Tailwind conflicts) and pass other props through to the underlying element.

### Utilities

- `cn(...classes)`: joins strings, arrays and `{ class: condition }` objects.
- `buttonVariants(variant = "primary", size = "md", className?)`: class string for links styled as buttons.
- `focusRing`, `cardClasses`, `tableClasses`, `controlClasses`: shared class strings (used by skeletons to match dimensions).

### Actions

- `Button`: `variant` `primary | secondary | ghost | danger | link`, `size` `sm | md | lg | icon`, `asChild` (Radix Slot), `loading` (spinner, `aria-busy`, disabled). Defaults to `type="button"`.
- `ConfirmDialog`: `{ trigger, title, description?, confirmLabel?, cancelLabel?, tone?: "danger" | "primary", onConfirm?, confirmButtonProps?, action?, method?, children? }`. Three modes:
  - `onConfirm`: async callback; shows loading, closes when it resolves.
  - External form: `confirmButtonProps={{ type: "submit", form: "delete-form" }}` submits `<form id="delete-form" action={serverAction}>` elsewhere on the page.
  - Children form: `action={serverAction}` (or a URL string) renders `<form action>` around `children` (e.g. hidden inputs) and the confirm button.

### Forms

- `Input`, `Textarea`: native elements, styled; `aria-invalid="true"` shows a danger border.
- `Select`: native `<select>`; `options?: { value, label, disabled? }[]`, `placeholder?` (empty first option), or `<option>` children.
- `Checkbox`, `Switch`: Radix; use `checked`/`onCheckedChange`, `name` for forms.
- `Label`: Radix label.
- `Field`: `<Field label hint? error? required? htmlFor?>{control}</Field>`. The single child element is cloned with `id`, `aria-describedby` (hint and error ids, merged with any existing value), `aria-invalid` (when `error`) and `required`. For custom controls pass a render prop: `<Field label="Email">{(p) => <MyInput {...p} />}</Field>`.

### Layout and content

- `Card`, `CardHeader`, `CardTitle` (`as?: "h2" | "h3" | "h4"`, default h3), `CardDescription`, `CardContent`, `CardFooter`.
- `Badge`: `tone` `neutral | success | warning | danger | info | primary`.
- `Alert`: `tone` `info | success | warning | danger`, `title?`. Danger is `role="alert"`, others `role="status"`.
- `Table`, `TableHeader`, `TableBody`, `TableRow` (h-12), `TableHead` (`scope="col"` default), `TableCell`, `TableCaption`. `Table` wraps the table in a horizontal scroll container; pass `scrollLabel` to make it a focusable, named region for keyboard scrolling.
- `Pagination`: `{ page, pageCount, hrefForPage(page), siblings? }`. Links only, works without JS; `aria-current="page"`, ellipses for gaps, disabled prev/next as `aria-disabled` spans. Renders nothing when `pageCount <= 1`. `paginationRange()` exposes the algorithm.
- `Breadcrumbs`: `{ items: { label, href? }[] }`; `nav aria-label="Breadcrumb"`, last item `aria-current="page"`.
- `EmptyState`: `{ icon?, title, description?, action?, headingLevel?: 2 | 3 | 4 }`.
- `PageHeader`: `{ title, description?, actions?, breadcrumbs? }` (title is the page `h1`).
- `Spinner`: `{ label = "Loading…", size? }`, `role="status"`.

### Overlays (Radix)

- `Dialog`, `DialogTrigger`, `DialogClose`, `DialogFooter`, `DialogContent` (`title` required, `description?`, `hideCloseButton?`). Focus is trapped, Escape closes, focus returns to the trigger.
- `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent` (`align="end"` default), `DropdownMenuItem` (`tone?: "danger"`, `onSelect`), `DropdownMenuSeparator`, `DropdownMenuLabel`.
- `Tabs`, `TabsList` (give it `aria-label`), `TabsTrigger`, `TabsContent`.
- `Tooltip`: `<Tooltip content="Delete" side? delayDuration?>{focusableChild}</Tooltip>`; includes its own provider. Do not rely on it for the accessible name.
- `Toaster` + `toast({ title, description?, tone?: "neutral" | "success" | "warning" | "danger" | "info", duration? })` returns `{ id, dismiss }`. Mount `Toaster` once; the store is a small module-level external store (`toastStore`), at most 5 toasts. Danger toasts are announced assertively (`type="foreground"`).

### Skeletons

`Skeleton` (decorative block), `SkeletonContainer`, `SkeletonText({ lines })`, `SkeletonAvatar({ size })`, `SkeletonCard({ lines })`, `SkeletonTable({ rows, columns })`, `SkeletonDashboard`, `SkeletonEditor`, `SkeletonArticle`, `SkeletonImage({ aspect: "1/1" | "4/3" | "3/2" | "16/9" | "21/9" | "3/4" })`, `SkeletonForm({ fields })`, `SkeletonNavigation`. Each composite has `aria-busy="true"` and an sr-only `label` (default "Loading…"). They reuse `cardClasses`, `tableClasses` and `controlClasses`, so they match Card padding/radius, TableRow height and Input height. The shimmer is disabled under `prefers-reduced-motion: reduce`.

### Theme

- `ThemeProvider({ defaultTheme = "system" })`, `useTheme()` → `{ theme, resolvedTheme, setTheme }`. Stores `light | dark | system` in `localStorage["nx-theme"]`, toggles the `dark` class and `color-scheme` on `<html>`, follows the OS setting for `system`.
- `ThemeToggle`: icon button switching between light and dark.
- `themeInitScript`: inline before paint; `THEME_STORAGE_KEY`.

### Navigation

- `Navbar({ brand, links: { label, href, active? }[], actions?, label = "Main" })`: desktop links from `md`; below that a menu button with `aria-expanded`/`aria-controls` toggles a panel (Escape closes).
- `Sidebar({ sections: { title?, items: { label, href, icon?, active?, badge? }[] }[], label = "Sidebar" })`: active item gets `aria-current="page"`.
- `Footer({ text?, links?, columns?: { title, links }[] })`.

Navigation components render plain `<a>` elements (full page loads in Next.js). Wrap or replace them if you need client-side routing.

### Icons

`@nexus-cms/ui/icons` exports `ICONS` (a fixed set of Lucide icons), `ICON_NAMES` and `IconName`. `@nexus-cms/blocks` uses it for feature grid icons.

## Tests

`pnpm test` (Vitest + jsdom + Testing Library). Every component has a behaviour test and an axe-core check (WCAG 2.x A/AA rules; `color-contrast` disabled because jsdom cannot compute styles; contrast is checked from the token values instead).
