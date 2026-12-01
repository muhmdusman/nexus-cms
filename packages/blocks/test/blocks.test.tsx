import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BLOCKS,
  faqItems,
  getBlock,
  isSafeUrl,
  renderBlock,
  schemaFromFields,
  validateBlockData,
  type BlockEntrySummary,
  type BlockImage,
  type BlockRenderContext,
  type FieldDef,
} from "../src/index.ts";
import { expectNoAxeViolations } from "./axe.ts";

const A1 = "0f8fad5b-d9cb-469f-a165-70867728950e";
const A2 = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const MISSING = "11111111-2222-4333-8444-555555555555";

const images: Record<string, BlockImage> = {
  [A1]: { src: "/media/a1.jpg", alt: "asset alt one", width: 800, height: 600, srcSet: "/media/a1-400.jpg 400w, /media/a1.jpg 800w", sizes: "100vw" },
  [A2]: { src: "/media/a2.png", alt: "asset alt two" },
};

function entries(n: number): BlockEntrySummary[] {
  return Array.from({ length: n }, (_, i) => ({
    title: `Post ${i + 1}`,
    href: `/blog/post-${i + 1}`,
    summary: `Summary ${i + 1}`,
    date: "2025-01-15T10:00:00Z",
    image: i === 0 ? images[A1]! : null,
  }));
}

function ctx(overrides: Partial<BlockRenderContext> = {}): BlockRenderContext {
  return { resolveImage: (id) => images[id] ?? null, recentEntries: entries(5), siteName: "Test site", ...overrides };
}

const EXPECTED_TYPES = [
  "hero",
  "cta",
  "feature_grid",
  "testimonials",
  "pricing",
  "faq",
  "stats",
  "gallery",
  "article_list",
  "author_profile",
  "newsletter",
  "logo_cloud",
];

/** Realistic data for every block, including images, to exercise all render paths. */
const SAMPLES: Record<string, unknown> = {
  hero: {
    heading: "Build faster",
    subheading: "A CMS for teams",
    image: A1,
    imageAlt: "Team at work",
    primaryCtaLabel: "Start",
    primaryCtaUrl: "https://example.org/start",
    secondaryCtaLabel: "Docs",
    secondaryCtaUrl: "/docs",
    alignment: "center",
  },
  cta: { heading: "Talk to us", text: "We reply fast", buttonLabel: "Email", buttonUrl: "mailto:hi@example.org", tone: "muted" },
  feature_grid: {
    heading: "Features",
    intro: "Everything you need",
    items: [
      { icon: "rocket", title: "Launch", text: "Ship it" },
      { icon: "lock", title: "Private", text: "" },
    ],
    columns: "2",
  },
  testimonials: {
    heading: "Love",
    items: [
      { quote: "Great product", author: "Ada", role: "CTO", image: A2 },
      { quote: "Solid", author: "Linus", role: "", image: MISSING },
    ],
  },
  pricing: {
    heading: "Plans",
    plans: [{ name: "Team", price: "$9", period: "/mo", description: "d", features: "One\n\nTwo\n", ctaLabel: "Buy", ctaUrl: "/buy", highlighted: true }],
  },
  faq: {
    heading: "FAQ",
    items: [
      { question: "Is it free?", answer: "Yes." },
      { question: "Can I export?", answer: "Any time." },
    ],
  },
  stats: { heading: "Numbers", items: [{ value: "42", label: "Answers" }] },
  gallery: {
    heading: "Photos",
    items: [
      { image: A1, caption: "Sunset" },
      { image: MISSING, caption: "Gone" },
      { image: A2, caption: "" },
    ],
    columns: "4",
  },
  article_list: { heading: "Latest", count: 2, layout: "list" },
  author_profile: {
    name: "Grace Hopper",
    role: "Admiral",
    bio: "Wrote compilers.",
    image: A1,
    links: [
      { label: "Website", url: "https://example.org" },
      { label: "Call", url: "tel:+15551234567" },
    ],
  },
  newsletter: { heading: "News", text: "Monthly", action: "https://list.example.org/subscribe", emailFieldName: "EMAIL", buttonLabel: "Join" },
  logo_cloud: {
    heading: "Customers",
    items: [
      { image: A1, name: "Acme", url: "https://acme.example" },
      { image: A2, name: "Globex", url: "" },
    ],
  },
};

describe("registry", () => {
  it("registers every required block exactly once", () => {
    expect(BLOCKS.map((b) => b.type).sort()).toEqual([...EXPECTED_TYPES].sort());
    for (const t of EXPECTED_TYPES) expect(getBlock(t)?.type).toBe(t);
    expect(getBlock("nope")).toBeUndefined();
  });

  for (const block of BLOCKS) {
    describe(block.type, () => {
      it("has metadata and field definitions", () => {
        expect(block.label.length).toBeGreaterThan(0);
        expect(block.description.length).toBeGreaterThan(0);
        expect(["content", "marketing", "media"]).toContain(block.category);
        expect(block.fields.length).toBeGreaterThan(0);
      });

      it("defaults pass the schema unchanged and render without errors", async () => {
        const parsed = block.schema.safeParse(block.defaults);
        expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
        expect(parsed.data).toEqual(block.defaults);
        expect(validateBlockData(block.type, block.defaults).ok).toBe(true);
        const el = renderBlock(block.type, block.defaults, ctx());
        expect(el).not.toBeNull();
        const { container } = render(<main>{el}</main>);
        await expectNoAxeViolations(container);
      });

      it("renders realistic sample data accessibly and server-side", async () => {
        const sample = SAMPLES[block.type];
        const checked = validateBlockData(block.type, sample);
        expect(checked.ok, checked.ok ? "" : checked.error).toBe(true);
        const el = renderBlock(block.type, sample, ctx());
        const { container } = render(<main>{el}</main>);
        expect(container.querySelector("section")).not.toBeNull();
        await expectNoAxeViolations(container);
        expect(renderToStaticMarkup(<>{renderBlock(block.type, sample, ctx())}</>)).toContain("<section");
      });

      it("rejects non-object data", () => {
        expect(validateBlockData(block.type, null).ok).toBe(false);
        expect(validateBlockData(block.type, "x").ok).toBe(false);
        expect(renderBlock(block.type, 42, ctx())).toBeNull();
      });
    });
  }
});

describe("renderBlock / validateBlockData", () => {
  it("returns null for unknown types and invalid data", () => {
    expect(renderBlock("unknown", {}, ctx())).toBeNull();
    expect(renderBlock("hero", { heading: "" }, ctx())).toBeNull();
    expect(renderBlock("cta", { ...(SAMPLES["cta"] as object), buttonUrl: "javascript:alert(1)" }, ctx())).toBeNull();
    const r = validateBlockData("unknown", {});
    expect(r.ok).toBe(false);
  });

  it("reports the failing path in the error", () => {
    const r = validateBlockData("hero", { heading: "Hi", primaryCtaUrl: "javascript:alert(1)" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/primaryCtaUrl/);
  });

  it("strips unknown keys and fills defaults", () => {
    const r = validateBlockData("hero", { heading: "Hi", evil: "<script>" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value["evil"]).toBeUndefined();
      expect(r.value["alignment"]).toBe("left");
      expect(r.value["image"]).toBeNull();
    }
  });

  it("escapes text content", () => {
    const html = renderToStaticMarkup(<>{renderBlock("cta", { ...(SAMPLES["cta"] as object), heading: "<img src=x onerror=alert(1)>" }, ctx())}</>);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});

describe("URL safety", () => {
  const bad = [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    " javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox(1)",
    "//evil.example/x",
    "/\\evil.example",
    "ftp://example.org",
    "https://",
    "example.org",
    "https://exa mple.org",
    "mailto:",
  ];
  const good = ["https://example.org/a?b=c#d", "http://example.org", "mailto:a@example.org", "tel:+1-555-0100", "/about", "/"];

  for (const url of bad) {
    it(`rejects ${JSON.stringify(url)}`, () => {
      expect(isSafeUrl(url)).toBe(false);
      expect(validateBlockData("cta", { ...(SAMPLES["cta"] as object), buttonUrl: url }).ok).toBe(false);
      expect(validateBlockData("hero", { heading: "x", primaryCtaUrl: url }).ok).toBe(false);
      expect(validateBlockData("author_profile", { name: "x", links: [{ label: "l", url }] }).ok).toBe(false);
    });
  }

  for (const url of good) {
    it(`accepts ${JSON.stringify(url)}`, () => {
      expect(isSafeUrl(url)).toBe(true);
      expect(validateBlockData("cta", { ...(SAMPLES["cta"] as object), buttonUrl: url }).ok).toBe(true);
    });
  }

  it("rejects over-long URLs", () => {
    expect(validateBlockData("cta", { ...(SAMPLES["cta"] as object), buttonUrl: `https://example.org/${"a".repeat(2100)}` }).ok).toBe(false);
  });
});

describe("text limits and field kinds", () => {
  it("rejects over-long text", () => {
    expect(validateBlockData("hero", { heading: "x".repeat(121) }).ok).toBe(false);
    expect(validateBlockData("hero", { heading: "x".repeat(120) }).ok).toBe(true);
    expect(validateBlockData("faq", { items: [{ question: "q", answer: "a".repeat(2001) }] }).ok).toBe(false);
    expect(validateBlockData("stats", { items: [{ value: "1".repeat(21), label: "l" }] }).ok).toBe(false);
  });

  it("enforces required fields, selects, images and list limits", () => {
    expect(validateBlockData("hero", { heading: "   " }).ok).toBe(false);
    expect(validateBlockData("hero", { heading: "x", alignment: "right" }).ok).toBe(false);
    expect(validateBlockData("hero", { heading: "x", image: "not-a-uuid" }).ok).toBe(false);
    expect(validateBlockData("gallery", { items: [{ image: null, caption: "c" }] }).ok).toBe(false);
    expect(validateBlockData("feature_grid", { items: [{ icon: "skull", title: "t" }] }).ok).toBe(false);
    const plan = (SAMPLES["pricing"] as { plans: unknown[] }).plans[0];
    expect(validateBlockData("pricing", { plans: [plan, plan, plan, plan, plan] }).ok).toBe(false);
    expect(validateBlockData("pricing", { plans: [{ ...(plan as object), highlighted: "yes" }] }).ok).toBe(false);
  });

  it("schemaFromFields builds schemas for every field kind", () => {
    const fields: FieldDef[] = [
      { name: "t", label: "T", kind: "text", required: true, maxLength: 5 },
      { name: "a", label: "A", kind: "textarea" },
      { name: "u", label: "U", kind: "url" },
      { name: "i", label: "I", kind: "image" },
      {
        name: "s",
        label: "S",
        kind: "select",
        options: [
          { value: "x", label: "X" },
          { value: "y", label: "Y" },
        ],
      },
      { name: "n", label: "N", kind: "number", min: 2, max: 4 },
      { name: "b", label: "B", kind: "boolean" },
      { name: "l", label: "L", kind: "list", maxItems: 1, itemFields: [{ name: "v", label: "V", kind: "text", required: true }] },
    ];
    const schema = schemaFromFields(fields);
    expect(schema.parse({ t: "hey" })).toEqual({ t: "hey", a: "", u: "", i: null, s: "x", n: 2, b: false, l: [] });
    expect(schema.safeParse({ t: "toolong" }).success).toBe(false);
    expect(schema.safeParse({ t: "ok", n: 5 }).success).toBe(false);
    expect(schema.safeParse({ t: "ok", n: Number.NaN }).success).toBe(false);
    expect(schema.safeParse({ t: "ok", l: [{ v: "1" }, { v: "2" }] }).success).toBe(false);
    expect(schema.safeParse({ t: "ok", l: [{}] }).success).toBe(false);
    expect(schema.safeParse({ t: "ok", u: "data:x" }).success).toBe(false);
    expect(() => schemaFromFields([{ name: "s", label: "S", kind: "select", options: [] }])).toThrow();
    expect(() => schemaFromFields([{ name: "l", label: "L", kind: "list" }])).toThrow();
  });
});

describe("images", () => {
  it("uses resolveImage with alt from data and width/height when provided", () => {
    render(<main>{renderBlock("gallery", SAMPLES["gallery"], ctx())}</main>);
    const img = screen.getByAltText("Sunset");
    expect(img.getAttribute("src")).toBe("/media/a1.jpg");
    expect(img.getAttribute("width")).toBe("800");
    expect(img.getAttribute("height")).toBe("600");
    expect(img.getAttribute("srcset")).toContain("400w");
    expect(img.getAttribute("sizes")).toBe("100vw");
    // Unresolved image omitted; empty caption falls back to the asset alt.
    expect(screen.queryByText("Gone")).toBeNull();
    expect(screen.getByAltText("asset alt two")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("uses author / logo names as alt text and omits unresolved images", () => {
    render(<main>{renderBlock("testimonials", SAMPLES["testimonials"], ctx())}</main>);
    expect(screen.getByAltText("Ada")).toBeTruthy();
    expect(screen.queryByAltText("Linus")).toBeNull();
    expect(screen.getByText("Linus")).toBeTruthy();
    expect(document.querySelectorAll("figure blockquote")).toHaveLength(2);
    render(<div>{renderBlock("logo_cloud", SAMPLES["logo_cloud"], ctx())}</div>);
    expect(screen.getByRole("link", { name: "Acme" }).getAttribute("href")).toBe("https://acme.example");
    expect(screen.getByAltText("Globex").closest("a")).toBeNull();
    render(<div>{renderBlock("author_profile", SAMPLES["author_profile"], ctx())}</div>);
    expect(screen.getByAltText("Grace Hopper")).toBeTruthy();
  });

  it("survives a throwing resolver", () => {
    const html = renderToStaticMarkup(
      <>
        {renderBlock(
          "hero",
          SAMPLES["hero"],
          ctx({
            resolveImage: () => {
              throw new Error("boom");
            },
          }),
        )}
      </>,
    );
    expect(html).toContain("Build faster");
    expect(html).not.toContain("<img");
  });
});

describe("article_list", () => {
  it("respects count", () => {
    render(<main>{renderBlock("article_list", { heading: "Latest", count: 2, layout: "grid" }, ctx())}</main>);
    const items = screen.getAllByRole("article");
    expect(items).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Post 1" }).getAttribute("href")).toBe("/blog/post-1");
    expect(screen.queryByText("Post 3")).toBeNull();
    expect(document.querySelector("time")?.getAttribute("datetime")).toBe("2025-01-15T10:00:00.000Z");
  });

  it("renders an empty state when there are no entries", async () => {
    const { container } = render(<main>{renderBlock("article_list", { count: 3 }, ctx({ recentEntries: [] }))}</main>);
    expect(screen.getByText(/No articles have been published yet/)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("validates count between 1 and 12 as a whole number", () => {
    expect(validateBlockData("article_list", { count: 0 }).ok).toBe(false);
    expect(validateBlockData("article_list", { count: 13 }).ok).toBe(false);
    expect(validateBlockData("article_list", { count: 2.5 }).ok).toBe(false);
    expect(validateBlockData("article_list", { count: "3" }).ok).toBe(false);
    expect(validateBlockData("article_list", { count: 12 }).ok).toBe(true);
  });

  it("skips entries with unsafe hrefs", () => {
    render(
      <main>
        {renderBlock(
          "article_list",
          { count: 5 },
          ctx({
            recentEntries: [
              { title: "Bad", href: "javascript:alert(1)" },
              { title: "Good", href: "/good" },
            ],
          }),
        )}
      </main>,
    );
    expect(screen.queryByText("Bad")).toBeNull();
    expect(screen.getByRole("link", { name: "Good" })).toBeTruthy();
  });
});

describe("newsletter", () => {
  it("renders a real post form to the https action with a labelled email input", async () => {
    const { container } = render(<main>{renderBlock("newsletter", SAMPLES["newsletter"], ctx())}</main>);
    const form = container.querySelector("form")!;
    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe("https://list.example.org/subscribe");
    const input = screen.getByLabelText("Email address") as HTMLInputElement;
    expect(input.type).toBe("email");
    expect(input.name).toBe("EMAIL");
    expect(input.required).toBe(true);
    expect(within(form).getByRole("button", { name: "Join" }).getAttribute("type")).toBe("submit");
    await expectNoAxeViolations(container);
  });

  it("defaults the email field name to email", () => {
    expect(getBlock("newsletter")?.defaults["emailFieldName"]).toBe("email");
  });

  it("rejects http and other non-https actions and unsafe field names", () => {
    const base = SAMPLES["newsletter"] as object;
    expect(validateBlockData("newsletter", { ...base, action: "http://list.example.org/subscribe" }).ok).toBe(false);
    expect(validateBlockData("newsletter", { ...base, action: "/subscribe" }).ok).toBe(false);
    expect(validateBlockData("newsletter", { ...base, action: "javascript:alert(1)" }).ok).toBe(false);
    expect(validateBlockData("newsletter", { ...base, emailFieldName: 'email" onfocus="x' }).ok).toBe(false);
    expect(renderBlock("newsletter", { ...base, action: "http://list.example.org/subscribe" }, ctx())).toBeNull();
  });
});

describe("faqItems", () => {
  const data = SAMPLES["faq"];
  const expected = [
    { question: "Is it free?", answer: "Yes." },
    { question: "Can I export?", answer: "Any time." },
  ];

  it("extracts items from a block node, its attrs, or raw data", () => {
    expect(faqItems({ type: "block", attrs: { blockType: "faq", data } })).toEqual(expected);
    expect(faqItems({ blockType: "faq", data })).toEqual(expected);
    expect(faqItems(data)).toEqual(expected);
  });

  it("returns [] for other blocks and invalid input", () => {
    expect(faqItems({ type: "block", attrs: { blockType: "hero", data: SAMPLES["hero"] } })).toEqual([]);
    expect(faqItems({ type: "block", attrs: { blockType: "faq", data: { items: [{ question: "" }] } } })).toEqual([]);
    expect(faqItems(null)).toEqual([]);
    expect(faqItems("faq")).toEqual([]);
    expect(faqItems([])).toEqual([]);
  });

  it("renders questions in details/summary", () => {
    render(<main>{renderBlock("faq", data, ctx())}</main>);
    expect(document.querySelectorAll("details")).toHaveLength(2);
    expect(screen.getByText("Is it free?").tagName).toBe("SUMMARY");
  });
});

describe("pricing and feature grid", () => {
  it("splits features one per line and marks the highlighted plan", () => {
    render(<main>{renderBlock("pricing", SAMPLES["pricing"], ctx())}</main>);
    expect(screen.getByText("One")).toBeTruthy();
    expect(screen.getByText("Two")).toBeTruthy();
    expect(screen.getByText("Recommended")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Buy\s*:\s*Team$/ }).getAttribute("href")).toBe("/buy");
  });

  it("renders icons as decorative svgs and items as a list", () => {
    const { container } = render(<main>{renderBlock("feature_grid", SAMPLES["feature_grid"], ctx())}</main>);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Launch", "Private"]);
    expect(container.querySelectorAll('[aria-hidden="true"] svg')).toHaveLength(2);
  });
});

describe("link resolution", () => {
  it("applies ctx.resolveHref to block links and keeps the original when the result is unsafe", () => {
    const base: BlockRenderContext = { resolveImage: () => null, recentEntries: [], siteName: "Site" };
    const data = { ...getBlock("cta")!.defaults, heading: "Go", buttonLabel: "Pricing", buttonUrl: "/pricing" };
    const mapped = renderToStaticMarkup(<>{renderBlock("cta", data, { ...base, resolveHref: (h) => `/s/o/s${h}` })}</>);
    expect(mapped).toContain('href="/s/o/s/pricing"');
    const unsafe = renderToStaticMarkup(<>{renderBlock("cta", data, { ...base, resolveHref: () => "javascript:alert(1)" })}</>);
    expect(unsafe).toContain('href="/pricing"');
  });
});
