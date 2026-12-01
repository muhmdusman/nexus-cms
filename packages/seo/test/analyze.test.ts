import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeSeo, countSyllables, looksEnglish, scoreFindings, type SeoAnalysis, type SeoAnalysisInput } from "../src/index.ts";

const para =
  "Sourdough bread is easy to bake at home. You need flour, water, salt and a healthy starter. " +
  "Mix the dough, let it rest, and fold it every hour. Bake it in a hot oven until the crust is deep brown. ";
// 40 words per paragraph, one keyword occurrence each: 1 x 2 / 40 = 5%. Pad with keyword-free text for ~1%.
const filler = "Patience matters more than fancy equipment. Keep notes about time and temperature so you can repeat good results. ";
const goodText = Array.from({ length: 10 }, () => para + filler.repeat(4)).join("\n");
const goodWords = goodText.split(/\s+/).filter(Boolean).length;

const good: SeoAnalysisInput = {
  title: "Sourdough bread at home",
  seoTitle: "Sourdough bread at home: a step-by-step guide",
  metaDescription: "A practical guide to baking sourdough bread at home: starter, dough, folding, shaping and baking in a regular oven.",
  slug: "sourdough-bread-guide",
  focusKeyword: "Sourdough Bread",
  url: "https://example.com/blog/sourdough-bread-guide",
  siteHost: "example.com",
  text: goodText,
  wordCount: goodWords,
  headings: [
    { level: 2, text: "Making sourdough bread" },
    { level: 3, text: "The starter" },
    { level: 2, text: "Baking" },
  ],
  images: [{ alt: "A sourdough loaf" }],
  links: [
    { href: "/blog/flour", text: "choosing flour" },
    { href: "https://www.example.com/blog/ovens", text: "oven guide" },
    { href: "https://wikipedia.org/wiki/Sourdough", text: "history of sourdough" },
  ],
  robotsIndex: true,
  contentType: "post",
  duplicates: { titles: 0, descriptions: 0 },
};

const run = (patch: Partial<SeoAnalysisInput> = {}): SeoAnalysis => analyzeSeo({ ...good, ...patch });
const sev = (a: SeoAnalysis, id: string): string | undefined => a.findings.find((f) => f.id === id)?.severity;
const msg = (a: SeoAnalysis, id: string): string => a.findings.find((f) => f.id === id)?.message ?? "";

describe("analyzeSeo: the good fixture", () => {
  it("has only good findings, a high score and English readability", () => {
    const a = run();
    const notGood = a.findings.filter((f) => f.severity !== "good");
    assert.deepEqual(notGood, []);
    assert.equal(a.score, 100);
    assert.ok(a.readability.fleschReadingEase !== null && a.readability.fleschReadingEase > 60);
    assert.ok(a.readability.averageSentenceLength !== null && a.readability.averageSentenceLength < 15);
    assert.equal(a.readability.longSentencesRatio, 0);
  });

  it("every non-good finding has a fix, and no message promises rankings", () => {
    const bad = analyzeSeo({
      title: "",
      slug: "",
      text: "",
      wordCount: 0,
      headings: [
        { level: 1, text: "x" },
        { level: 3, text: "y" },
      ],
      images: [{ alt: null }],
      links: [{ href: "/a", text: "here" }],
      robotsIndex: false,
      focusKeyword: "kw",
      duplicates: { titles: 1, descriptions: 1 },
    });
    for (const f of [...bad.findings, ...run().findings]) {
      if (f.severity !== "good") assert.ok(f.fix && f.fix.length > 10, f.id);
      assert.doesNotMatch(`${f.message} ${f.fix ?? ""}`, /rank|boost|guarantee|top of google|#1/i, f.id);
    }
  });

  it("is deterministic", () => {
    assert.deepEqual(run(), run());
  });
});

describe("analyzeSeo: title and description", () => {
  it("title-missing and title-length", () => {
    assert.equal(sev(run({ title: "  ", seoTitle: null }), "title-missing"), "problem");
    assert.equal(sev(run({ title: "  ", seoTitle: null }), "title-length"), undefined);
    assert.equal(sev(run(), "title-missing"), undefined);
    assert.equal(sev(run({ seoTitle: "Short" }), "title-length"), "improvement");
    assert.match(msg(run({ seoTitle: "Short" }), "title-length"), /5 characters/);
    const long = run({ seoTitle: "x".repeat(72) });
    assert.equal(sev(long, "title-length"), "improvement");
    assert.match(msg(long, "title-length"), /72 characters.*truncated/);
  });

  it("falls back to the title when seoTitle is empty", () => {
    assert.match(msg(run({ seoTitle: " ", title: "A title that is long enough for search" }), "title-length"), /38 characters/);
  });

  it("description-missing and description-length", () => {
    assert.equal(sev(run({ metaDescription: null }), "description-missing"), "improvement");
    assert.equal(sev(run({ metaDescription: null }), "description-length"), undefined);
    assert.equal(sev(run(), "description-missing"), undefined);
    assert.equal(sev(run(), "description-length"), "good");
    assert.equal(sev(run({ metaDescription: "Too short." }), "description-length"), "improvement");
    assert.match(msg(run({ metaDescription: "d".repeat(200) }), "description-length"), /200 characters/);
  });
});

describe("analyzeSeo: slug", () => {
  it("accepts a short descriptive slug", () => assert.equal(sev(run(), "slug-quality"), "good"));
  it("flags long, wordy, numeric, stop-word-only and empty slugs", () => {
    assert.match(msg(run({ slug: "a".repeat(80) }), "slug-quality"), /80 characters/);
    assert.match(msg(run({ slug: "one-two-three-four-five-six-seven-sourdough-bread" }), "slug-quality"), /9 words/);
    assert.match(msg(run({ slug: "12345", focusKeyword: null }), "slug-quality"), /only numbers/);
    assert.match(msg(run({ slug: "the-and-of", focusKeyword: null }), "slug-quality"), /stop words/);
    assert.equal(sev(run({ slug: "" }), "slug-quality"), "problem");
  });
  it("requires the focus keyword words when a keyword is set", () => {
    assert.match(msg(run({ slug: "baking-guide" }), "slug-quality"), /focus keyword/);
    assert.equal(sev(run({ slug: "baking-guide", focusKeyword: null }), "slug-quality"), "good");
  });
});

describe("analyzeSeo: headings", () => {
  it("headings-h1", () => {
    assert.equal(sev(run({ headings: [{ level: 1, text: "Again" }, ...good.headings] }), "headings-h1"), "problem");
    assert.equal(sev(run(), "headings-h1"), "good");
  });
  it("headings-order", () => {
    const a = run({
      headings: [
        { level: 2, text: "Intro" },
        { level: 4, text: "Deep" },
      ],
    });
    assert.equal(sev(a, "headings-order"), "improvement");
    assert.match(msg(a, "headings-order"), /H2 → H4/);
    assert.equal(sev(run({ headings: [{ level: 3, text: "Starts at three" }] }), "headings-order"), "improvement");
    assert.equal(
      sev(
        run({
          headings: [
            { level: 2, text: "a" },
            { level: 3, text: "b" },
            { level: 2, text: "c" },
          ],
        }),
        "headings-order",
      ),
      "good",
    );
  });
  it("headings-none only for content over 300 words", () => {
    assert.equal(sev(run({ headings: [] }), "headings-none"), "improvement");
    assert.equal(sev(run({ headings: [], wordCount: 250 }), "headings-none"), undefined);
    assert.equal(sev(run(), "headings-none"), "good");
  });
});

describe("analyzeSeo: images", () => {
  it("counts images without alt text", () => {
    const a = run({ images: [{ alt: null }, { alt: "  " }, { alt: "ok" }] });
    assert.equal(sev(a, "images-alt"), "improvement");
    assert.match(msg(a, "images-alt"), /2 of 3 images/);
    assert.equal(sev(run(), "images-alt"), "good");
  });
  it("images-none only for posts over 600 words", () => {
    assert.equal(sev(run({ images: [], wordCount: 700 }), "images-none"), "improvement");
    assert.equal(sev(run({ images: [], wordCount: 500 }), "images-none"), undefined);
    assert.equal(sev(run({ images: [], wordCount: 700, contentType: "page" }), "images-none"), undefined);
    assert.equal(sev(run({ images: [], wordCount: 700 }), "images-alt"), undefined);
  });
});

describe("analyzeSeo: links", () => {
  it("classifies relative and same-host links as internal (www ignored)", () => {
    assert.match(msg(run(), "links-internal"), /2 internal links/);
    assert.match(msg(run(), "links-external"), /1 external link\b/);
  });
  it("links-internal and links-external are improvements when missing", () => {
    const a = run({ links: [{ href: "https://other.org", text: "other" }] });
    assert.equal(sev(a, "links-internal"), "improvement");
    assert.equal(sev(a, "links-external"), "good");
    const b = run({
      links: [
        { href: "/x", text: "x page" },
        { href: "mailto:a@b.co", text: "mail" },
        { href: "#top", text: "top" },
      ],
    });
    assert.equal(sev(b, "links-external"), "improvement");
  });
  it("uses the host of url when siteHost is missing", () => {
    assert.match(msg(run({ siteHost: null }), "links-internal"), /2 internal links/);
  });
  it("links-empty-text", () => {
    const a = run({ links: [...good.links, { href: "/a", text: "" }, { href: "/b", text: "Click here" }, { href: "/c", text: "here." }] });
    assert.equal(sev(a, "links-empty-text"), "improvement");
    assert.match(msg(a, "links-empty-text"), /3 of 6 links/);
    assert.equal(sev(run(), "links-empty-text"), "good");
    assert.equal(sev(run({ links: [] }), "links-empty-text"), undefined);
  });
});

describe("analyzeSeo: content length and content types", () => {
  it("problem under 100 words, improvement under 300", () => {
    assert.equal(sev(run({ wordCount: 50 }), "content-length"), "problem");
    assert.equal(sev(run({ wordCount: 200 }), "content-length"), "improvement");
    assert.equal(sev(run({ wordCount: 300 }), "content-length"), "good");
  });
  it("is skipped for author, category and tag pages", () => {
    for (const contentType of ["author", "category", "tag"]) {
      const a = run({ wordCount: 20, contentType, links: [] });
      assert.equal(sev(a, "content-length"), undefined, contentType);
      assert.equal(sev(a, "links-internal"), undefined, contentType);
    }
  });
});

describe("analyzeSeo: focus keyword", () => {
  it("all keyword checks pass on the good fixture", () => {
    for (const id of ["keyword-title", "keyword-description", "keyword-intro", "keyword-headings", "keyword-slug", "keyword-density"])
      assert.equal(sev(run(), id), "good", id);
  });
  it("no keyword checks without a keyword", () => {
    assert.ok(!run({ focusKeyword: "  " }).findings.some((f) => f.id.startsWith("keyword-")));
  });
  it("flags each missing placement", () => {
    const a = run({ focusKeyword: "rye crackers" });
    for (const id of ["keyword-title", "keyword-description", "keyword-intro", "keyword-headings", "keyword-slug"]) assert.equal(sev(a, id), "improvement", id);
    assert.equal(sev(a, "keyword-density"), "improvement");
    assert.match(msg(a, "keyword-density"), /0 times/);
  });
  it("matches whole words only", () => {
    assert.equal(sev(run({ focusKeyword: "sour" }), "keyword-title"), "improvement");
  });
  it("keyword-intro only looks at the first 100 words (or 10%)", () => {
    const late = `${"Plain words here. ".repeat(60)}Sourdough bread at the end.`;
    assert.equal(sev(run({ text: late }), "keyword-intro"), "improvement");
    assert.equal(sev(run({ text: `Sourdough bread first. ${late}` }), "keyword-intro"), "good");
  });
  it("keyword-density flags stuffing above 3%", () => {
    const stuffed = "Sourdough bread is sourdough bread. Buy sourdough bread today. ".repeat(10);
    const a = run({ text: stuffed });
    assert.equal(sev(a, "keyword-density"), "problem");
    assert.match(msg(a, "keyword-density"), /stuffing/);
  });
  it("is case- and accent-insensitive", () => {
    const fr = run({
      seoTitle: "La crème brûlée maison, recette facile et rapide",
      metaDescription: "Une recette de creme brulee simple, avec des ingrédients du quotidien et une cuisson au four douce et régulière.",
      slug: "creme-brulee-maison",
      focusKeyword: "CRÈME BRÛLÉE",
      headings: [{ level: 2, text: "Préparer la Crème Brûlée" }],
      text: "La creme brulee est un dessert. " + "Le sucre caramélise sous le gril. ".repeat(30),
    });
    for (const id of ["keyword-title", "keyword-description", "keyword-intro", "keyword-headings", "keyword-slug"]) assert.equal(sev(fr, id), "good", id);
    assert.equal(sev(run({ focusKeyword: "SOURDOUGH bread" }), "keyword-title"), "good");
  });
  it("keyword-slug ignores stop words in the keyword", () => {
    assert.equal(sev(run({ focusKeyword: "bread at home", slug: "bread-home" }), "keyword-slug"), "good");
  });
});

describe("analyzeSeo: duplicates and noindex", () => {
  it("duplicate-title and duplicate-description", () => {
    const a = run({ duplicates: { titles: 2, descriptions: 1 } });
    assert.equal(sev(a, "duplicate-title"), "problem");
    assert.match(msg(a, "duplicate-title"), /2 other entries/);
    assert.equal(sev(a, "duplicate-description"), "problem");
    assert.match(msg(a, "duplicate-description"), /1 other entry /);
    assert.equal(sev(run(), "duplicate-title"), "good");
    assert.equal(sev(run({ duplicates: undefined }), "duplicate-title"), undefined);
    assert.equal(sev(run({ metaDescription: null, duplicates: { titles: 0, descriptions: 3 } }), "duplicate-description"), undefined);
  });
  it("noindex is a problem-level notice", () => {
    const a = run({ robotsIndex: false });
    assert.equal(sev(a, "noindex"), "problem");
    assert.match(msg(a, "noindex"), /will not show it in search results/);
    assert.equal(sev(run(), "noindex"), undefined);
    assert.equal(sev(run({ robotsIndex: undefined }), "noindex"), undefined);
  });
});

describe("analyzeSeo: readability", () => {
  it("flags texts where more than 25% of sentences are long", () => {
    const longSentence =
      "This sentence keeps going and going with many extra words that add more and more detail about the process of baking a loaf of bread at home today. ";
    const a = run({ text: longSentence.repeat(3) + "Short one. " });
    assert.equal(sev(a, "readability-sentences"), "improvement");
    assert.equal(a.readability.longSentencesRatio, 0.75);
    assert.equal(sev(run(), "readability-sentences"), "good");
  });
  it("simple text reads easier than complex text", () => {
    const simple = run({ text: "The cat sat on the mat. The dog ran to the park. We had fun in the sun. It was a good day for all of us." });
    const complex = run({
      text: "Institutional characterization of epistemological considerations necessitates comprehensive methodological deliberation. Consequently, organizational responsibilities are fundamentally interdependent with the administrative infrastructure of the institution.",
    });
    assert.ok(simple.readability.fleschReadingEase! > complex.readability.fleschReadingEase!);
    assert.ok(complex.readability.fleschReadingEase! >= 0 && simple.readability.fleschReadingEase! <= 100);
  });
  it("returns null readability and skips the check for non-English text", () => {
    for (const text of [
      "Le pain au levain est facile à faire à la maison. Il faut de la farine, de l'eau et du sel.",
      "Хлеб на закваске легко испечь дома. Нужны мука, вода и соль.",
      "家でサワードウのパンを焼くのは簡単です。",
      "",
    ]) {
      const a = run({ text });
      assert.deepEqual(a.readability, { fleschReadingEase: null, averageSentenceLength: null, longSentencesRatio: null }, text);
      assert.equal(sev(a, "readability-sentences"), undefined);
    }
  });
  it("helpers", () => {
    assert.deepEqual(["the", "table", "beautiful", "readability"].map(countSyllables), [1, 2, 4, 5]);
    assert.equal(countSyllables("123"), 0);
    assert.equal(looksEnglish("The cat sat on the mat and it was happy."), true);
    assert.equal(looksEnglish("El gato se sentó en la alfombra y estaba feliz."), false);
  });
});

describe("analyzeSeo: score", () => {
  it("a good article scores higher than a bad one", () => {
    const bad = analyzeSeo({
      title: "Hi",
      slug: "123",
      text: "Click here.",
      wordCount: 2,
      headings: [{ level: 1, text: "Hi" }],
      images: [{ alt: null }],
      links: [{ href: "https://x.co", text: "here" }],
      focusKeyword: "bread",
      robotsIndex: false,
      duplicates: { titles: 3, descriptions: 0 },
    });
    const medium = run({ metaDescription: null, images: [{ alt: null }], links: [] });
    assert.ok(run().score > medium.score && medium.score > bad.score, `${run().score} > ${medium.score} > ${bad.score}`);
    assert.ok(bad.score >= 0 && bad.score < 40, String(bad.score));
  });
  it("problems weigh more than improvements", () => {
    assert.equal(scoreFindings([{ id: "content-length", severity: "good", message: "" }]), 100);
    assert.equal(scoreFindings([{ id: "content-length", severity: "improvement", message: "" }]), 50);
    assert.equal(scoreFindings([{ id: "content-length", severity: "problem", message: "" }]), 0);
    assert.equal(scoreFindings([]), 100);
  });
});
