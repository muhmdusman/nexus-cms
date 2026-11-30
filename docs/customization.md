# Customization

This page covers what you can change without forking, and how to extend NEXUS in code: themes, block types, content types and adapters.

## Themes

Public sites are styled with CSS variables from `@nexus-cms/themes`. Choose a theme per website in **Settings**:

| Key         | Name                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| `default`   | Default (also follows the visitor's dark mode, using the `midnight` palette, and shows a theme toggle) |
| `editorial` | Editorial                                                                                              |
| `midnight`  | Midnight                                                                                               |
| `contrast`  | High contrast                                                                                          |

Overrides, also in **Settings**, are validated by `validateOverrides`:

| Override      | Values                                                                                          |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `primary`     | hex color (`#rgb` or `#rrggbb`); the text color on primary is chosen automatically for contrast |
| `accent`      | hex color                                                                                       |
| `fontHeading` | `sans`, `serif`, `mono`                                                                         |
| `radius`      | `none`, `small`, `medium`, `large`                                                              |

An invalid override set is ignored as a whole. The public layout (`apps/web/src/components/site/theme.ts`) injects `themeCss(theme, overrides, ".nx-site")` as a `<style>` element with the CSP nonce. The variables are `--site-bg`, `--site-fg`, `--site-muted`, `--site-muted-fg`, `--site-surface`, `--site-border`, `--site-primary`, `--site-primary-fg`, `--site-accent`, `--site-font-sans`, `--site-font-heading`, `--site-radius` and `--site-content-width`. Blocks and the site chrome read them with fallbacks, for example `bg-[var(--site-primary,#1d4ed8)]`.

**Adding a theme in code:** add a `ThemeDefinition` to `THEMES` in `packages/themes/src/index.ts` (key, name, and a full set of tokens), and extend `packages/themes/test/themes.test.ts`. The existing tests check contrast of the built-in palettes; keep body text and primary text readable. The settings page lists every entry of `THEMES`.

The dashboard uses `@nexus-cms/ui` tokens and has its own light/dark toggle; it is not themed per site.

## Adding a block type

Blocks live in `packages/blocks`. The editor's block dialog, the settings form, validation and public rendering all come from the block definition, so a new block needs no editor code.

1. Create `packages/blocks/src/blocks/<name>.tsx` exporting a `BlockDefinition`:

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
     {
       name: "text",
       label: "Quote",
       kind: "textarea",
       required: true,
       maxLength: 600,
     },
     { name: "source", label: "Source", kind: "text", maxLength: 120 },
   ];

   export const quote: BlockDefinition<QuoteData> = {
     type: "quote", // ^[a-z][a-z0-9_]{1,40}$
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

   For a `url` field, render the link with `href={linkHref(ctx, data.url)}` (import `linkHref` from `../schema.ts`; `Render` receives `{ data, ctx }`). This applies the site base path to site-relative links such as `/about`.

   Field kinds: `text`, `textarea`, `url`, `image` (a media asset id), `select`, `number`, `boolean`, `list` (with `itemFields` and `maxItems`). URL fields accept `https:`, `http:`, `mailto:`, `tel:` and relative paths. For rules a field cannot express, chain `.refine()` on the schema.

2. Add it to `BLOCKS` in `packages/blocks/src/registry.ts` and export its data type from `packages/blocks/src/index.ts`.
3. Add sample data to `SAMPLES` in `packages/blocks/test/blocks.test.tsx`. The shared tests then check that the defaults pass the schema, that the block renders on the server, and run axe on it. Run `pnpm --filter @nexus-cms/blocks test`.
4. The block now appears in **Insert block** and on the reusable blocks page. Images referenced by `image` fields of inline blocks are tracked in `media_usage` and made public on publish like other media. Images in reusable blocks are not in `media_usage`; they are made public when an entry that embeds the block is published, or when the block is saved while a published entry embeds it, and they count as in published use, so they cannot be deleted ([Content](content.md#reusable-blocks)).

Block data is stored inside documents (inline blocks) or in `content_blocks` (reusable blocks). If you later change a block's fields, existing data that no longer passes the schema renders nothing and the editor shows "This block's settings are incomplete or invalid. Edit it to fix them." Keep changes backward compatible, or migrate the data with a SQL migration.

More detail is in the [blocks README](../packages/blocks/README.md).

## Adding a content type

**Custom types need no code.** Create them at **Website → Content types → New** with a key, a URL prefix and fields (see [Content](content.md#custom-types)). They are available in the editor, the entries list, the public site (`/s/<org>/<site>/<prefix>/<slug>`, rendered as a `WebPage` with a "Details" list of the custom fields), the sitemap (when enabled on the SEO page) and the API.

**A new built-in type** (created for every website) needs a migration that:

1. replaces `public.create_site` to insert the new type,
2. replaces `private.apply_builtin_type_defaults` (prefix, `has_body`, sort order, name) and `private.builtin_type_fields` (field definitions),
3. adds the key to the default `sitemap_settings.include_types` in `create_site`, and
4. backfills existing sites (insert the type and run the defaults for each site).

Then add any special rendering to `apps/web/src/components/site/entry-view.tsx` (the JSON-LD type is chosen there) and tests in `database/tests/rls.sql` and `packages/content/test`. Never edit an existing migration; add a new one (see [Local development](local-development.md#migrations)).

## Writing an adapter

Business logic only knows the ports in `packages/core/src/ports`. To support another provider (a different object store, queue, scanner, mail service, cache or rate limiter):

1. Create a package `packages/adapter-<name>` with `"type": "module"`, an `exports` entry pointing at `src/index.ts`, and a dependency on `@nexus-cms/core`. Put the provider SDK only in this package.
2. Implement the port interface. For example, `JobQueue` requires `enqueue`, `claim`, `extendLease` (the worker renews leases of running jobs with it), `complete` and `fail`, and `ObjectStorage` requires `put`, `get`, `head`, `delete`, `copy`, `list` and `createUploadTarget` (a browser upload target that enforces the exact content type and size and expires).
3. Run the contract suite from `@nexus-cms/core/testing` against it. The suites use `node:test`, so run the file with `node --test`:

   ```ts
   // packages/adapter-example/test/storage.test.ts
   import { storageContract } from "@nexus-cms/core/testing";
   import { ExampleStorage } from "../src/index.ts";

   storageContract("example", async () => {
     const bucket = `nexus-test-${crypto.randomUUID().slice(0, 8)}`;
     const storage = new ExampleStorage({ bucket /* ... */ });
     return {
       storage,
       cleanup: async () => {
         /* empty and delete the bucket */
       },
     };
   });
   ```

   | Suite                                       | Factory returns                                                                                                                 |
   | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
   | `storageContract(name, factory)`            | `{ storage, cleanup }`                                                                                                          |
   | `queueContract(name, (clock) => ...)`       | `{ queue, cleanup }`; use `clock.now` as the queue's time source                                                                |
   | `scannerContract(name, factory)`            | `{ scanner, infected, cleanup }`; `infected` is a sample the scanner must flag (for example EICAR), or `null` to skip that test |
   | `cacheContract(name, (clock) => ...)`       | `{ cache, cleanup }`                                                                                                            |
   | `rateLimiterContract(name, (clock) => ...)` | `{ limiter, cleanup, usesInjectedClock? }`                                                                                      |
   | `authContract(name, (clock) => ...)`        | `{ auth, lastToken(email), cleanup }`                                                                                           |
   | `localAuthStoreContract(name, factory)`     | `{ store, cleanup }`                                                                                                            |

   If the test needs a real service, skip it when the service is not configured and add a `NEXUS_REQUIRE_<NAME>` flag that turns the skip into a failure, like the existing adapters (see [Local development](local-development.md#integration-suites-and-nexus_require_)).

4. Wire it into the composition root: add a value to the matching `*_DRIVER` enum in `packages/runtime/src/config.ts` (with any new settings and production rules), and construct the adapter in `packages/runtime/src/container.ts`. Nothing else should import the adapter.
5. Document the new settings in [Configuration](configuration.md).

The existing adapters are good references: `packages/adapter-s3` (storage, tested against SeaweedFS), `packages/adapter-postgres` (database, queue, auth store, rate limiter), `packages/core/src/adapters/scanners.ts` (ClamAV over a TCP socket).
