import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { THEMES, contrastRatio, getTheme, readableForeground, relativeLuminance, themeCss, validateOverrides, type ThemeDefinition } from "../src/index.ts";

describe("THEMES", () => {
  it("includes the required theme keys", () => {
    const keys = THEMES.map((t) => t.key);
    for (const k of ["default", "editorial", "midnight", "contrast"]) assert.ok(keys.includes(k), k);
    assert.equal(new Set(keys).size, keys.length, "keys are unique");
  });

  for (const theme of THEMES) {
    it(`${theme.key}: fg/bg, mutedFg/bg, fg/surface and primaryFg/primary, primary/bg contrast >= 4.5`, () => {
      const t = theme.tokens;
      for (const [a, b] of [
        [t.fg, t.bg],
        [t.mutedFg, t.bg],
        [t.mutedFg, t.muted],
        [t.fg, t.surface],
        [t.primaryFg, t.primary],
        [t.primary, t.bg],
      ] as const) {
        const ratio = contrastRatio(a, b);
        assert.ok(ratio >= 4.5, `${theme.key}: ${a} on ${b} = ${ratio.toFixed(2)}`);
      }
    });
  }

  it("editorial uses serif headings, midnight is dark", () => {
    assert.match(getTheme("editorial").tokens.fontHeading, /serif/);
    assert.ok(relativeLuminance(getTheme("midnight").tokens.bg) < 0.05);
  });
});

describe("getTheme", () => {
  it("returns the matching theme or default", () => {
    assert.equal(getTheme("midnight").key, "midnight");
    assert.equal(getTheme("nope").key, "default");
    assert.equal(getTheme(null).key, "default");
    assert.equal(getTheme(undefined).key, "default");
  });
});

describe("contrast helpers", () => {
  it("computes known ratios", () => {
    assert.equal(Math.round(contrastRatio("#000000", "#ffffff")), 21);
    assert.equal(contrastRatio("#777", "#777"), 1);
    assert.ok(Math.abs(contrastRatio("#767676", "#ffffff") - 4.54) < 0.01);
  });

  it("readableForeground picks the higher-contrast color", () => {
    assert.equal(readableForeground("#ffffff"), "#000000");
    assert.equal(readableForeground("#000"), "#ffffff");
    assert.equal(readableForeground("#1d4ed8"), "#ffffff");
    assert.equal(readableForeground("#ffd700"), "#000000");
    assert.equal(readableForeground("#7aa2ff"), "#000000");
    assert.throws(() => readableForeground("red"), TypeError);
  });
});

describe("validateOverrides", () => {
  it("accepts valid overrides", () => {
    const r = validateOverrides({ primary: "#ABC", accent: "#112233", fontHeading: "serif", radius: "large" });
    assert.deepEqual(r, { ok: true, value: { primary: "#abc", accent: "#112233", fontHeading: "serif", radius: "large" } });
    assert.deepEqual(validateOverrides({}), { ok: true, value: {} });
    assert.deepEqual(validateOverrides(null), { ok: true, value: {} });
  });

  for (const bad of ["red;}body{x", "url(https://evil.example/x)", "#11223344", "#12", "red", "#ggg", " #fff", "#fff;", "expression(alert(1))", "</style>"]) {
    it(`rejects color ${JSON.stringify(bad)}`, () => {
      const r = validateOverrides({ primary: bad });
      assert.equal(r.ok, false);
      const r2 = validateOverrides({ accent: bad });
      assert.equal(r2.ok, false);
    });
  }

  it("rejects non-string colors, bad enums, unknown keys and non-objects", () => {
    assert.equal(validateOverrides({ primary: 123 }).ok, false);
    assert.equal(validateOverrides({ fontHeading: "comic" }).ok, false);
    assert.equal(validateOverrides({ radius: "1px;}" }).ok, false);
    assert.equal(validateOverrides({ bg: "#fff" }).ok, false);
    assert.equal(validateOverrides("x").ok, false);
    assert.equal(validateOverrides([]).ok, false);
    const r = validateOverrides({ primary: "x", radius: "huge" });
    assert.ok(!r.ok && r.errors.length === 2);
  });
});

function declarations(css: string): Map<string, string> {
  const inner = css.slice(css.indexOf("{") + 1, -1);
  return new Map(
    inner.split(";").map((d) => {
      const i = d.indexOf(":");
      return [d.slice(0, i), d.slice(i + 1)] as [string, string];
    }),
  );
}

describe("themeCss", () => {
  const expectedVars = [
    "--site-bg",
    "--site-fg",
    "--site-muted",
    "--site-muted-fg",
    "--site-surface",
    "--site-border",
    "--site-primary",
    "--site-primary-fg",
    "--site-accent",
    "--site-font-sans",
    "--site-font-heading",
    "--site-radius",
    "--site-content-width",
  ];

  for (const theme of THEMES) {
    it(`${theme.key}: emits every variable inside a single wrapper with no unsafe characters`, () => {
      const css = themeCss(theme);
      assert.ok(css.startsWith(".nx-site{") && css.endsWith("}"));
      assert.equal(css.split("{").length - 1, 1);
      assert.equal(css.split("}").length - 1, 1);
      assert.ok(!css.includes("<"));
      assert.deepEqual([...declarations(css).keys()], expectedVars);
      assert.equal(declarations(css).get("--site-bg"), theme.tokens.bg);
    });
  }

  it("applies overrides and derives a readable primary foreground", () => {
    const css = themeCss(getTheme("default"), { primary: "#ffd700", accent: "#00ff00", fontHeading: "mono", radius: "none" });
    const d = declarations(css);
    assert.equal(d.get("--site-primary"), "#ffd700");
    assert.equal(d.get("--site-primary-fg"), "#000000");
    assert.equal(d.get("--site-accent"), "#00ff00");
    assert.match(d.get("--site-font-heading") ?? "", /monospace/);
    assert.equal(d.get("--site-radius"), "0");
  });

  it("supports a custom selector and rejects unsafe selectors", () => {
    assert.ok(themeCss(getTheme("default"), undefined, ":root").startsWith(":root{"));
    assert.ok(themeCss(getTheme("default"), {}, "#site .page").startsWith("#site .page{"));
    assert.throws(() => themeCss(getTheme("default"), {}, "a{}b"), TypeError);
    assert.throws(() => themeCss(getTheme("default"), {}, "</style>"), TypeError);
  });

  it("ignores injected override values (never emits raw user strings)", () => {
    const evil = { primary: "red;}body{background:url(x)}", radius: "large" } as unknown as Parameters<typeof themeCss>[1];
    const css = themeCss(getTheme("default"), evil);
    assert.ok(!css.includes("body"));
    assert.ok(!css.includes("url("));
    assert.equal(declarations(css).get("--site-primary"), getTheme("default").tokens.primary);
  });

  it("falls back to safe defaults when a custom theme definition carries unsafe values", () => {
    const base = getTheme("default");
    const custom: ThemeDefinition = {
      ...base,
      key: "custom",
      tokens: {
        ...base.tokens,
        bg: "#fff;}*{color:red",
        fontSans: '"Open Sans;}</style>',
        fontHeading: '"Unclosed, serif',
        radius: "calc(1px)",
        contentWidth: "80rem",
      },
    };
    const css = themeCss(custom);
    const d = declarations(css);
    assert.equal(d.get("--site-bg"), base.tokens.bg);
    assert.equal(d.get("--site-font-sans"), base.tokens.fontSans);
    assert.equal(d.get("--site-font-heading"), base.tokens.fontHeading);
    assert.equal(d.get("--site-radius"), base.tokens.radius);
    assert.equal(d.get("--site-content-width"), "80rem");
    assert.ok(!css.includes("<"));
    assert.equal(css.split("{").length - 1, 1);
  });
});
