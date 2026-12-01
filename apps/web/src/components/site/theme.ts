import { getTheme, relativeLuminance, resolveTokens, themeCss, validateOverrides, type ThemeOverrides } from "@nexus-cms/themes";

/**
 * The stylesheet of a public site, scoped to `.nx-site`:
 * 1. the theme's `--site-*` variables (themeCss validates every value, so stored overrides cannot inject CSS);
 * 2. for the "default" theme only, a dark variant under `.dark .nx-site` (the html `dark` class is set by the app's
 *    ThemeProvider from the visitor's OS setting or toggle). Other themes are fixed palettes ("midnight" is always
 *    dark, "editorial" and "contrast" always light) and do not switch. The dark variant keeps the font and radius
 *    overrides but uses the dark palette's colors, because color overrides were chosen against a light background;
 * 3. a bridge that points the UI kit's `--nx-*` tokens at the site variables, so @nexus-cms/ui components used in the
 *    site chrome (navbar, footer, pagination, empty states) follow the site theme;
 * 4. layout rules for full-width landing pages.
 * Everything is static text or validated tokens; there is no user-provided string in the output.
 */
export function siteThemeCss(themeKey: string, rawOverrides: Record<string, unknown>): { css: string; supportsDark: boolean } {
  const theme = getTheme(themeKey);
  // An invalid override object is ignored as a whole, exactly as themeCss does.
  const checked = validateOverrides(rawOverrides);
  const overrides: ThemeOverrides = checked.ok ? checked.value : {};
  const isDark = relativeLuminance(resolveTokens(theme).bg) < 0.2;
  const parts = [themeCss(theme, overrides), `.nx-site{color-scheme:${isDark ? "dark" : "light"}}`];
  const supportsDark = theme.key === "default";
  if (supportsDark) {
    const layoutOnly: ThemeOverrides = {
      ...(overrides.fontHeading ? { fontHeading: overrides.fontHeading } : {}),
      ...(overrides.radius ? { radius: overrides.radius } : {}),
    };
    parts.push(themeCss(getTheme("midnight"), layoutOnly, ".dark .nx-site"), ".dark .nx-site{color-scheme:dark}");
  }
  parts.push(BRIDGE, LAYOUT);
  return { css: parts.join("\n"), supportsDark };
}

const BRIDGE =
  ".nx-site{--nx-bg:var(--site-bg);--nx-fg:var(--site-fg);--nx-muted:var(--site-muted);--nx-muted-fg:var(--site-muted-fg);--nx-surface:var(--site-surface);--nx-surface-2:var(--site-muted);--nx-border:var(--site-border);--nx-primary:var(--site-primary);--nx-primary-fg:var(--site-primary-fg);--nx-ring:var(--site-primary);--nx-radius:var(--site-radius)}";

const LAYOUT = [
  ".nx-site .nx-container{width:100%;max-width:var(--site-content-width);margin-inline:auto;padding-inline:1rem}",
  "@media (min-width:640px){.nx-site .nx-container{padding-inline:1.5rem}}",
  // Landing pages: blocks span the full width; plain rich text between them stays at a readable measure.
  ".nx-site .nx-landing>:not(.not-prose){max-width:min(65ch,100%);margin-inline:auto;padding-inline:1rem}",
  ".nx-site a.nx-link{color:var(--site-primary);text-underline-offset:4px}",
  ".nx-site a.nx-link:hover{text-decoration:underline}",
].join("\n");
