/**
 * Site themes for NEXUS CMS. Zero runtime dependencies.
 *
 * Themes are emitted as CSS custom properties (`--site-*`) scoped to a selector
 * (default `.nx-site`). Every emitted value is validated against a strict
 * grammar so that stored overrides can never inject CSS.
 */

export interface ThemeTokens {
  bg: string;
  fg: string;
  muted: string;
  mutedFg: string;
  surface: string;
  border: string;
  primary: string;
  primaryFg: string;
  accent: string;
  fontSans: string;
  fontHeading: string;
  radius: string;
  contentWidth: string;
}

export interface ThemeDefinition {
  key: string;
  name: string;
  description: string;
  tokens: ThemeTokens;
}

export interface ThemeOverrides {
  primary?: string;
  accent?: string;
  fontHeading?: "sans" | "serif" | "mono";
  radius?: "none" | "small" | "medium" | "large";
}

export const FONT_STACKS = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
} as const satisfies Record<NonNullable<ThemeOverrides["fontHeading"]>, string>;

export const RADIUS_SCALE = {
  none: "0",
  small: "0.25rem",
  medium: "0.5rem",
  large: "1rem",
} as const satisfies Record<NonNullable<ThemeOverrides["radius"]>, string>;

const DEFAULT_THEME: ThemeDefinition = {
  key: "default",
  name: "Default",
  description: "Clean, light and neutral. A safe starting point for any site.",
  tokens: {
    bg: "#ffffff",
    fg: "#111827",
    muted: "#f3f4f6",
    mutedFg: "#4b5563",
    surface: "#f9fafb",
    border: "#e5e7eb",
    primary: "#1d4ed8",
    primaryFg: "#ffffff",
    accent: "#7c3aed",
    fontSans: FONT_STACKS.sans,
    fontHeading: FONT_STACKS.sans,
    radius: RADIUS_SCALE.medium,
    contentWidth: "72rem",
  },
};

export const THEMES: readonly ThemeDefinition[] = Object.freeze(
  [
    DEFAULT_THEME,
    {
      key: "editorial",
      name: "Editorial",
      description: "Warm paper tones with serif headings, made for long-form writing.",
      tokens: {
        bg: "#fbf7f0",
        fg: "#2b2118",
        muted: "#f1e9dc",
        mutedFg: "#5c4d3c",
        surface: "#ffffff",
        border: "#e4d8c4",
        primary: "#9a3412",
        primaryFg: "#ffffff",
        accent: "#b45309",
        fontSans: FONT_STACKS.sans,
        fontHeading: FONT_STACKS.serif,
        radius: RADIUS_SCALE.small,
        contentWidth: "68rem",
      },
    },
    {
      key: "midnight",
      name: "Midnight",
      description: "A dark theme with soft blue highlights.",
      tokens: {
        bg: "#0b1020",
        fg: "#e5e7eb",
        muted: "#1a2135",
        mutedFg: "#a3adc2",
        surface: "#121a2e",
        border: "#2a3550",
        primary: "#7aa2ff",
        primaryFg: "#0b1020",
        accent: "#f472b6",
        fontSans: FONT_STACKS.sans,
        fontHeading: FONT_STACKS.sans,
        radius: RADIUS_SCALE.medium,
        contentWidth: "72rem",
      },
    },
    {
      key: "contrast",
      name: "High contrast",
      description: "Maximum contrast black on white with strong borders.",
      tokens: {
        bg: "#ffffff",
        fg: "#000000",
        muted: "#f0f0f0",
        mutedFg: "#1f1f1f",
        surface: "#ffffff",
        border: "#000000",
        primary: "#0000cc",
        primaryFg: "#ffffff",
        accent: "#b00020",
        fontSans: FONT_STACKS.sans,
        fontHeading: FONT_STACKS.sans,
        radius: RADIUS_SCALE.none,
        contentWidth: "72rem",
      },
    },
  ].map((t) => Object.freeze({ ...t, tokens: Object.freeze({ ...t.tokens }) })),
);

/** Returns the theme with the given key, or the default theme. */
export function getTheme(key: string | null | undefined): ThemeDefinition {
  if (typeof key === "string") {
    const found = THEMES.find((t) => t.key === key);
    if (found) return found;
  }
  return THEMES[0] ?? DEFAULT_THEME;
}

// ---------------------------------------------------------------------------
// Validation grammar
// ---------------------------------------------------------------------------

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const LENGTH = /^(?:0|\d{1,4}(?:\.\d{1,4})?(?:px|rem|em|ch|vw|%))$/;
const FONT_FAMILY = /^(?:[A-Za-z0-9-]+(?: [A-Za-z0-9-]+)*|"[A-Za-z0-9 -]+"|'[A-Za-z0-9 -]+')$/;
const SIMPLE_SELECTOR = /^(?::root|[.#]?[A-Za-z_][A-Za-z0-9_-]*)(?:\s*>?\s*(?::root|[.#]?[A-Za-z_][A-Za-z0-9_-]*))*$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}

function isFontStack(value: string): boolean {
  if (value.length === 0 || value.length > 300) return false;
  return value.split(",").every((part) => FONT_FAMILY.test(part.trim()));
}

function isLength(value: string): boolean {
  return LENGTH.test(value);
}

const OVERRIDE_KEYS = new Set(["primary", "accent", "fontHeading", "radius"]);

export function validateOverrides(input: unknown): { ok: true; value: ThemeOverrides } | { ok: false; errors: string[] } {
  if (input === null || input === undefined) return { ok: true, value: {} };
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["Overrides must be an object."] };
  }
  const record = input as Record<string, unknown>;
  const errors: string[] = [];
  const value: ThemeOverrides = {};

  for (const key of Object.keys(record)) {
    if (!OVERRIDE_KEYS.has(key)) errors.push(`Unknown override "${key.slice(0, 40)}".`);
  }

  for (const key of ["primary", "accent"] as const) {
    const v = record[key];
    if (v === undefined) continue;
    if (isHexColor(v)) value[key] = v.toLowerCase();
    else errors.push(`${key} must be a hex color like #1d4ed8 or #fff.`);
  }

  const font = record["fontHeading"];
  if (font !== undefined) {
    if (font === "sans" || font === "serif" || font === "mono") value.fontHeading = font;
    else errors.push('fontHeading must be one of "sans", "serif", "mono".');
  }

  const radius = record["radius"];
  if (radius !== undefined) {
    if (radius === "none" || radius === "small" || radius === "medium" || radius === "large") value.radius = radius;
    else errors.push('radius must be one of "none", "small", "medium", "large".');
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value };
}

// ---------------------------------------------------------------------------
// Contrast
// ---------------------------------------------------------------------------

function expandHex(hex: string): [number, number, number] {
  if (!isHexColor(hex)) throw new TypeError(`Invalid hex color: ${String(hex).slice(0, 20)}`);
  let h = hex.slice(1);
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** WCAG 2.x relative luminance of an sRGB hex color. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = expandHex(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio between two hex colors (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Picks black or white, whichever has the higher contrast against `hex`. */
export function readableForeground(hex: string): "#000000" | "#ffffff" {
  return contrastRatio(hex, "#000000") >= contrastRatio(hex, "#ffffff") ? "#000000" : "#ffffff";
}

// ---------------------------------------------------------------------------
// CSS output
// ---------------------------------------------------------------------------

type TokenKind = "color" | "font" | "length";

const TOKEN_VARS: readonly [keyof ThemeTokens, string, TokenKind][] = [
  ["bg", "--site-bg", "color"],
  ["fg", "--site-fg", "color"],
  ["muted", "--site-muted", "color"],
  ["mutedFg", "--site-muted-fg", "color"],
  ["surface", "--site-surface", "color"],
  ["border", "--site-border", "color"],
  ["primary", "--site-primary", "color"],
  ["primaryFg", "--site-primary-fg", "color"],
  ["accent", "--site-accent", "color"],
  ["fontSans", "--site-font-sans", "font"],
  ["fontHeading", "--site-font-heading", "font"],
  ["radius", "--site-radius", "length"],
  ["contentWidth", "--site-content-width", "length"],
];

function safeValue(kind: TokenKind, value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const v = value.trim();
  const valid = kind === "color" ? isHexColor(v) : kind === "font" ? isFontStack(v) : isLength(v);
  return valid ? v : fallback;
}

/** Resolves the final tokens for a theme plus (validated) overrides. */
export function resolveTokens(theme: ThemeDefinition, overrides?: ThemeOverrides): ThemeTokens {
  const tokens: ThemeTokens = { ...theme.tokens };
  if (overrides) {
    const checked = validateOverrides(overrides);
    // Invalid override objects are ignored entirely; callers should validate on save.
    if (checked.ok) {
      const o = checked.value;
      if (o.primary) {
        tokens.primary = o.primary;
        tokens.primaryFg = readableForeground(o.primary);
      }
      if (o.accent) tokens.accent = o.accent;
      if (o.fontHeading) tokens.fontHeading = FONT_STACKS[o.fontHeading];
      if (o.radius) tokens.radius = RADIUS_SCALE[o.radius];
    }
  }
  return tokens;
}

/**
 * Emits `selector{--site-bg:...;...}`. Each value is checked against a strict
 * grammar (hex colors, safe font stacks, simple lengths); anything else falls
 * back to the default theme's value. The selector must be a simple selector
 * chain (e.g. `.nx-site`, `:root`, `#site .page`).
 */
export function themeCss(theme: ThemeDefinition, overrides?: ThemeOverrides, selector = ".nx-site"): string {
  if (!SIMPLE_SELECTOR.test(selector)) throw new TypeError("themeCss: unsupported selector");
  const tokens = resolveTokens(theme, overrides);
  const decls = TOKEN_VARS.map(([key, name, kind]) => `${name}:${safeValue(kind, tokens[key], DEFAULT_THEME.tokens[key])}`);
  return `${selector}{${decls.join(";")}}`;
}
