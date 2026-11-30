# @nexus-cms/themes

Site themes for NEXUS CMS public sites, emitted as CSS custom properties. Zero runtime dependencies.

## Usage

```ts
import { getTheme, themeCss, validateOverrides } from "@nexus-cms/themes";

// On save (server action): validate the overrides a site admin submitted.
const checked = validateOverrides(formInput);
if (!checked.ok) return { errors: checked.errors };

// On render: emit the CSS and inline it in a <style> element (add your CSP nonce).
const css = themeCss(getTheme(site.themeKey), site.themeOverrides); // ".nx-site{--site-bg:#ffffff;...}"
```

Wrap the public site in an element with the `nx-site` class (or pass another selector as the third argument, e.g. `":root"`), then style with `var(--site-primary)` and the other variables.

## API

| Export                                               | Description                                                                                                                                                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `THEMES`                                             | Built-in themes: `default` (clean light), `editorial` (warm paper, serif headings), `midnight` (dark), `contrast` (high contrast).                                                                             |
| `getTheme(key)`                                      | Theme by key; falls back to `default` for unknown, `null` or `undefined`.                                                                                                                                      |
| `validateOverrides(input)`                           | `{ ok: true, value }` or `{ ok: false, errors }`. Colors must be `#rgb` or `#rrggbb`. `fontHeading` is `sans`, `serif` or `mono`; `radius` is `none`, `small`, `medium` or `large`. Unknown keys are rejected. |
| `themeCss(theme, overrides?, selector = ".nx-site")` | One CSS rule with every variable. Overrides are re-validated; an invalid override object is ignored as a whole. When `primary` is overridden, `primaryFg` becomes `readableForeground(primary)`.               |
| `readableForeground(hex)`                            | `#000000` or `#ffffff`, whichever has the higher WCAG contrast against `hex`. Throws `TypeError` for invalid hex.                                                                                              |
| `contrastRatio(a, b)`, `relativeLuminance(hex)`      | WCAG 2.x helpers.                                                                                                                                                                                              |
| `resolveTokens(theme, overrides?)`                   | Final token values after overrides.                                                                                                                                                                            |
| `FONT_STACKS`, `RADIUS_SCALE`, `isHexColor`          | The value tables behind the override enums.                                                                                                                                                                    |

### Emitted variables

`--site-bg`, `--site-fg`, `--site-muted`, `--site-muted-fg`, `--site-surface`, `--site-border`, `--site-primary`, `--site-primary-fg`, `--site-accent`, `--site-font-sans`, `--site-font-heading`, `--site-radius`, `--site-content-width`.

## Security

Theme overrides are user-controlled input. `themeCss` never interpolates raw strings:

- colors must match `#rgb` / `#rrggbb`;
- font stacks must be comma-separated bare names or fully quoted names of letters, digits, spaces and hyphens;
- lengths must be a number with `px`, `rem`, `em`, `ch`, `vw` or `%` (or `0`);
- the selector must be a simple selector chain (`.class`, `#id`, element, `:root`, joined by spaces or `>`), otherwise `themeCss` throws.

Any token value that fails its grammar (for example in a custom `ThemeDefinition`) falls back to the default theme's value. The output therefore never contains `<`, `;` inside a value, or braces beyond the single wrapper rule.

## Accessibility

Tests assert that for every theme `fg`/`bg`, `mutedFg`/`bg`, `mutedFg`/`muted`, `fg`/`surface` and `primaryFg`/`primary` have a contrast ratio of at least 4.5:1.

## Tests

`pnpm test` runs `node --test "test/**/*.test.ts"` (Node strips the TypeScript types).
