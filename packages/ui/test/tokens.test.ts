import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

function block(selector: string): Record<string, string> {
  const re = new RegExp(`(^|\\n)${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`);
  const body = re.exec(css)?.[2] ?? "";
  return Object.fromEntries([...body.matchAll(/--nx-([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const s = parseInt(full.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TOKENS = [
  "bg",
  "fg",
  "muted",
  "muted-fg",
  "surface",
  "surface-2",
  "border",
  "primary",
  "primary-fg",
  "danger",
  "danger-fg",
  "success",
  "warning",
  "ring",
  "radius",
];

describe("design tokens", () => {
  for (const mode of [":root", ".dark"]) {
    const t = block(mode);
    it(`${mode} defines every token`, () => {
      for (const name of TOKENS) expect(t[name], name).toBeTruthy();
    });

    it(`${mode} text pairs have contrast >= 4.5:1`, () => {
      const pairs: [string, string][] = [
        ["fg", "bg"],
        ["fg", "surface"],
        ["fg", "surface-2"],
        ["fg", "muted"],
        ["muted-fg", "bg"],
        ["muted-fg", "muted"],
        ["muted-fg", "surface"],
        ["primary-fg", "primary"],
        ["danger-fg", "danger"],
        ["primary", "bg"],
        ["danger", "bg"],
        ["success", "bg"],
        ["warning", "bg"],
      ];
      for (const [fg, bg] of pairs) {
        const ratio = contrast(t[fg]!, t[bg]!);
        expect(ratio, `${mode} ${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("maps every token into the Tailwind theme", () => {
    const theme = /@theme inline\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    for (const name of TOKENS.filter((n) => n !== "radius")) {
      expect(theme).toContain(`--color-${name}: var(--nx-${name});`);
    }
    expect(theme).toContain("--radius-lg: var(--nx-radius);");
    expect(css).toContain("@custom-variant dark");
  });
});
