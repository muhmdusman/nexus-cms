# @nexus-cms/blocks

Typed content and marketing blocks for NEXUS CMS. A block is stored inside an editor document as:

```json
{ "type": "block", "attrs": { "blockType": "hero", "data": { "heading": "..." } } }
```

Each block definition carries its editor fields, a zod schema built from those fields, defaults and a server-renderable React component.

## API

```ts
import { BLOCKS, getBlock, validateBlockData, renderBlock, faqItems, schemaFromFields, isSafeUrl, linkHref } from "@nexus-cms/blocks";

// Editor: list blocks and build forms from block.fields; insert block.defaults.
// Server (on save): reject invalid data.
const checked = validateBlockData(node.attrs.blockType, node.attrs.data);
if (!checked.ok) throw new Error(checked.error);

// Public site (server component): validates again, returns null for unknown/invalid blocks.
renderBlock(node.attrs.blockType, node.attrs.data, {
  resolveImage: (assetId) => mediaLookup.get(assetId) ?? null, // { src, alt, width?, height?, srcSet?, sizes? }
  recentEntries, // used by article_list
  siteName,
  resolveHref: (href) => (href.startsWith("/") ? `/s/acme/blog${href}` : href), // optional
});

// SEO: FAQPage JSON-LD. Accepts a block node, its attrs, or faq data; [] otherwise.
faqItems(node);
```

| Export                                 | Notes                                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `BLOCKS`, `getBlock(type)`             | The registry.                                                                                                                |
| `validateBlockData(type, data)`        | `{ ok: true, value }` (parsed: unknown keys stripped, defaults filled) or `{ ok: false, error }` with `path: message` pairs. |
| `renderBlock(type, data, ctx)`         | `ReactElement` or `null`.                                                                                                    |
| `schemaFromFields(fields)`             | zod object schema from `FieldDef[]`.                                                                                         |
| `isSafeUrl`, `isHttpsUrl`, `isAssetId` | Validators used by the schemas.                                                                                              |
| `linkHref(ctx, url)`                   | The URL to put in `href`: `ctx.resolveHref(url)` when set and the result passes `isSafeUrl`, otherwise `url` unchanged.      |
| `faqItems(data)`                       | `{ question, answer }[]`.                                                                                                    |
| `HeroData`, `CtaData`, ...             | Data types for each block.                                                                                                   |

## Blocks

| Type             | Category  | Fields                                                                                                                                                                                                                                                                   |
| ---------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hero`           | marketing | heading*, subheading, image, imageAlt, primary CTA label/url, secondary CTA label/url, alignment (left/center)                                                                                                                                                           |
| `cta`            | marketing | heading*, text, buttonLabel*, buttonUrl*, tone (primary/muted/plain)                                                                                                                                                                                                     |
| `feature_grid`   | marketing | heading, intro, items (icon from `ICON_NAMES`, title*, text; max 12), columns (2/3/4)                                                                                                                                                                                    |
| `testimonials`   | marketing | heading, items (quote*, author*, role, image; max 12)                                                                                                                                                                                                                    |
| `pricing`        | marketing | heading, plans (name*, price*, period, description, features one per line, ctaLabel, ctaUrl, highlighted; max 4)                                                                                                                                                         |
| `faq`            | content   | heading, items (question*, answer*; max 30)                                                                                                                                                                                                                              |
| `stats`          | marketing | heading, items (value*, label*; max 8)                                                                                                                                                                                                                                   |
| `gallery`        | media     | heading, items (image*, caption; max 48), columns (2/3/4)                                                                                                                                                                                                                |
| `article_list`   | content   | heading, count (whole number 1 to 12), layout (grid/list). Renders `ctx.recentEntries`, with an empty state.                                                                                                                                                             |
| `author_profile` | content   | name*, role, bio, image, links (label*, url*; max 8)                                                                                                                                                                                                                     |
| `newsletter`     | marketing | heading, text, action* (https only), emailFieldName* (default `email`), buttonLabel*. Renders `<form method="post" action>` to the provider with a labelled email input. The default action is a placeholder (`https://example.com/subscribe`); editors must replace it. |
| `logo_cloud`     | media     | heading, items (image*, name*, url)                                                                                                                                                                                                                                      |

`*` = required.

## Field kinds and validation

| Kind                | Stored as                                | Rules                                                                                                                                                                                                           |
| ------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text` / `textarea` | string                                   | trimmed; `maxLength` (default 300 / 5000); required means non-empty; optional defaults to `""`                                                                                                                  |
| `url`               | string                                   | `https://`, `http://`, `mailto:`, `tel:` or a `/relative` path. Rejects `javascript:`, `data:`, any other scheme, `//host`, backslashes, whitespace and control characters. Max 2048. Optional defaults to `""` |
| `image`             | media asset uuid or `null`               | required images cannot be `null`                                                                                                                                                                                |
| `select`            | one of `options[].value`                 | optional defaults to the first option                                                                                                                                                                           |
| `number`            | finite number within `min`/`max`         | optional defaults to `min ?? 0`                                                                                                                                                                                 |
| `boolean`           | boolean                                  | defaults to `false`                                                                                                                                                                                             |
| `list`              | array of objects built from `itemFields` | `maxItems` (default 50); required means at least one item; defaults to `[]`                                                                                                                                     |

## Rendering rules

- Server-renderable: no hooks, no `"use client"`. All text goes through React (escaped).
- Semantic HTML: each block is a `<section>` with an `h2` (items use `h3`), lists are `<ul>`, testimonials use `<figure>`/`<blockquote>`/`<figcaption>`, FAQ uses `<details>`/`<summary>`.
- Images come from `ctx.resolveImage(assetId)`. Alt text comes from the data (hero `imageAlt`, gallery caption, logo name, author name, testimonial author), falling back to the asset's alt. `width`, `height`, `srcSet` and `sizes` are passed through. An unresolved image (or a throwing resolver) is omitted; gallery and logo cloud render nothing when no image resolves.
- `article_list` skips entries whose `href` fails `isSafeUrl`.
- Link URLs from block data (hero, CTA, pricing, author profile and logo cloud links) go through `linkHref(ctx, url)`. The optional `ctx.resolveHref` lets the caller rewrite them; the public site and the API use it to prefix site-relative links such as `/about` with the site's base path. New blocks with link fields should do the same.
- Styling uses Tailwind classes with `@nexus-cms/themes` variables and fallbacks, e.g. `bg-[var(--site-primary,#1d4ed8)]`. Add `@source "<path>/packages/blocks/src";` to the app stylesheet so Tailwind generates them.

## Adding a block

1. Create `src/blocks/<name>.tsx`:
   ```tsx
   import type { ZodType } from "zod";
   import { schemaFromFields } from "../schema.ts";
   import { s } from "../styles.ts";
   import type { BlockDefinition, FieldDef } from "../types.ts";

   export interface QuoteData {
     text: string;
     source: string;
   }

   const fields: FieldDef[] = [
     { name: "text", label: "Quote", kind: "textarea", required: true, maxLength: 600 },
     { name: "source", label: "Source", kind: "text", maxLength: 120 },
   ];

   export const quote: BlockDefinition<QuoteData> = {
     type: "quote",
     label: "Quote",
     description: "A pull quote.",
     category: "content",
     fields,
     schema: schemaFromFields(fields) as ZodType<QuoteData>,
     defaults: { text: "Something memorable.", source: "" },
     Render: ({ data }) => (
       <section className={s.section}>
         <figure className={s.container}>
           <blockquote>
             <p>{data.text}</p>
           </blockquote>
           {data.source ? <figcaption>{data.source}</figcaption> : null}
         </figure>
       </section>
     ),
   };
   ```
   Keep the TypeScript data type in sync with the fields. If a rule cannot be expressed as a field (for example "https only"), chain `.refine()` on the generated schema, as `newsletter` does.
2. Register it in `BLOCKS` in `src/registry.ts` and export its data type from `src/index.ts`.
3. Add realistic data to `SAMPLES` in `test/blocks.test.tsx`. The shared tests then check that defaults pass the schema and render, that the sample renders server-side, and run axe. Add tests for block-specific rules.
4. The editor picks the block up from `BLOCKS`; no editor change is needed for the form.

## Tests

`pnpm test` (Vitest + jsdom + Testing Library + axe-core; `color-contrast` is disabled because jsdom cannot compute styles).
