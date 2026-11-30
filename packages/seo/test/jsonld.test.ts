import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  articleJsonLd,
  blogPostingJsonLd,
  breadcrumbListJsonLd,
  collectionPageJsonLd,
  faqPageJsonLd,
  InvalidStructuredDataError,
  isIsoDate,
  organizationJsonLd,
  personJsonLd,
  serializeJsonLd,
  validateJsonLd,
  webPageJsonLd,
  websiteJsonLd,
} from "../src/index.ts";

const post = { headline: "A headline", url: "https://example.com/p", datePublished: "2026-01-02T03:04:05Z", publisherName: "Pub" };

describe("articleJsonLd", () => {
  it("supports Article type and multiple authors", () => {
    const ld = articleJsonLd({
      ...post,
      type: "Article",
      authors: [{ name: " Ada ", url: "https://a.co/ada" }, { name: "Grace", url: "/relative" }, { name: "  " }],
    });
    assert.equal(ld["@type"], "Article");
    assert.deepEqual(ld.author, [
      { "@type": "Person", name: "Ada", url: "https://a.co/ada" },
      { "@type": "Person", name: "Grace" },
    ]);
  });
  it("a single author is an object, as before", () => {
    assert.deepEqual(articleJsonLd({ ...post, authors: [{ name: "Ada" }] }).author, { "@type": "Person", name: "Ada" });
    assert.equal(articleJsonLd(post)["@type"], "BlogPosting");
  });
  it("blogPostingJsonLd stays compatible", () => {
    assert.deepEqual(blogPostingJsonLd({ ...post, authorName: "Ada" }), articleJsonLd({ ...post, authorName: "Ada" }));
    assert.equal(blogPostingJsonLd({ ...post, authorName: "" }).author, undefined);
  });
  it("omits an empty publisher instead of emitting a nameless Organization", () => {
    assert.equal(articleJsonLd({ ...post, publisherName: " " }).publisher, undefined);
  });
  it("throws on invalid required data", () => {
    assert.throws(() => articleJsonLd({ ...post, type: "NewsArticle" as "Article" }), InvalidStructuredDataError);
    assert.throws(() => articleJsonLd({ ...post, url: "ftp://a.co" }), InvalidStructuredDataError);
    assert.throws(() => articleJsonLd({ ...post, dateModified: "soon" }), InvalidStructuredDataError);
  });
});

describe("site, organization, person, page builders", () => {
  it("websiteJsonLd", () => {
    assert.deepEqual(websiteJsonLd({ name: " Site ", url: "https://a.co", description: " About ", inLanguage: "pt-BR" }), {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Site",
      url: "https://a.co",
      description: "About",
      inLanguage: "pt-BR",
    });
    assert.equal(websiteJsonLd({ name: "S", url: "https://a.co", inLanguage: "english please" }).inLanguage, undefined);
    assert.throws(() => websiteJsonLd({ name: "", url: "https://a.co" }), InvalidStructuredDataError);
    assert.throws(() => websiteJsonLd({ name: "S", url: "a.co" }), InvalidStructuredDataError);
  });
  it("organizationJsonLd filters sameAs and drops a relative logo", () => {
    const ld = organizationJsonLd({
      name: "Org",
      url: "https://a.co",
      logoUrl: "/logo.png",
      sameAs: ["https://x.com/org", "@org", "https://x.com/org", "javascript:alert(1)"],
    });
    assert.deepEqual(ld.sameAs, ["https://x.com/org"]);
    assert.equal(ld.logo, undefined);
    assert.equal(organizationJsonLd({ name: "Org", url: "https://a.co", logoUrl: "https://a.co/l.png" }).logo, "https://a.co/l.png");
    assert.throws(() => organizationJsonLd({ name: "Org", url: "" }), InvalidStructuredDataError);
  });
  it("personJsonLd", () => {
    const ld = personJsonLd({ name: "Ada", url: "https://a.co/ada", imageUrl: "https://a.co/a.jpg", jobTitle: " Editor ", description: "", sameAs: [] });
    assert.deepEqual(ld, {
      "@context": "https://schema.org",
      "@type": "Person",
      name: "Ada",
      url: "https://a.co/ada",
      image: "https://a.co/a.jpg",
      jobTitle: "Editor",
    });
    assert.throws(() => personJsonLd({ name: "   " }), InvalidStructuredDataError);
  });
  it("webPageJsonLd validates dates and the breadcrumb id", () => {
    const ld = webPageJsonLd({
      name: "About",
      url: "https://a.co/about",
      datePublished: "2026-01-02",
      dateModified: "2026-03-04T05:06:07+02:00",
      breadcrumbId: "https://a.co/about#breadcrumb",
      inLanguage: "en",
    });
    assert.deepEqual(ld.breadcrumb, { "@id": "https://a.co/about#breadcrumb" });
    assert.equal(ld.datePublished, "2026-01-02");
    assert.equal(webPageJsonLd({ name: "A", url: "https://a.co", breadcrumbId: "#bc" }).breadcrumb, undefined);
    assert.throws(() => webPageJsonLd({ name: "A", url: "https://a.co", datePublished: "02/01/2026" }), InvalidStructuredDataError);
    assert.throws(() => webPageJsonLd({ name: "A", url: "https://a.co", datePublished: "2026-02-31" }), InvalidStructuredDataError);
    assert.throws(() => webPageJsonLd({ name: "A", url: "https://a.co", datePublished: "2026-05-01", dateModified: "2026-04-01" }), InvalidStructuredDataError);
  });
  it("collectionPageJsonLd", () => {
    assert.equal(collectionPageJsonLd({ name: "Tag: bread", url: "https://a.co/tag/bread" })["@type"], "CollectionPage");
    assert.throws(() => collectionPageJsonLd({ name: "x", url: "/tag/bread" }), InvalidStructuredDataError);
  });
});

describe("faqPageJsonLd", () => {
  it("trims, drops empty items and nests acceptedAnswer", () => {
    const ld = faqPageJsonLd([
      { question: " Why? ", answer: " Because. " },
      { question: "", answer: "orphan" },
      { question: "No answer", answer: "  " },
    ]);
    assert.deepEqual(ld.mainEntity, [{ "@type": "Question", name: "Why?", acceptedAnswer: { "@type": "Answer", text: "Because." } }]);
  });
  it("throws when empty and keeps at most 100 items", () => {
    assert.throws(() => faqPageJsonLd([]), InvalidStructuredDataError);
    assert.throws(() => faqPageJsonLd([{ question: " ", answer: " " }]), InvalidStructuredDataError);
    const many = faqPageJsonLd(Array.from({ length: 150 }, (_, i) => ({ question: `Q${i}`, answer: `A${i}` })));
    assert.equal((many.mainEntity as unknown[]).length, 100);
  });
});

describe("validateJsonLd", () => {
  it("every builder's output validates", () => {
    const all = [
      blogPostingJsonLd({ ...post, authorName: "Ada", imageUrls: ["https://a.co/i.webp"] }),
      articleJsonLd({ ...post, type: "Article", authors: [{ name: "A" }, { name: "B" }] }),
      breadcrumbListJsonLd([
        { name: "Home", url: "https://a.co" },
        { name: "Post", url: "https://a.co/p" },
      ]),
      websiteJsonLd({ name: "S", url: "https://a.co" }),
      organizationJsonLd({ name: "O", url: "https://a.co", logoUrl: "https://a.co/l.png", sameAs: ["https://x.com/o"] }),
      personJsonLd({ name: "P", url: "https://a.co/p" }),
      webPageJsonLd({ name: "W", url: "https://a.co/w", datePublished: "2026-01-01", dateModified: "2026-01-02" }),
      collectionPageJsonLd({ name: "C", url: "https://a.co/c" }),
      faqPageJsonLd([{ question: "Q", answer: "A" }]),
    ];
    for (const ld of all) assert.deepEqual(validateJsonLd(ld), { ok: true }, String(ld["@type"]));
    assert.deepEqual(validateJsonLd(all), { ok: true });
    // The validated output also survives serialization.
    assert.deepEqual(validateJsonLd(JSON.parse(serializeJsonLd(all))), { ok: true });
  });
  it("accepts a valid Product and rejects one without offers or reviews", () => {
    assert.deepEqual(
      validateJsonLd({ "@context": "https://schema.org", "@type": "Product", name: "Loaf", offers: { "@type": "Offer", price: "5", priceCurrency: "EUR" } }),
      { ok: true },
    );
    assert.equal(validateJsonLd({ "@context": "https://schema.org", "@type": "Product", name: "Loaf" }).ok, false);
  });
  it("reports context, type and required-property errors", () => {
    const r = validateJsonLd([
      { "@context": "http://schema.org", "@type": "WebSite", name: "S", url: "https://a.co" },
      { "@context": "https://schema.org", "@type": "Recipe", name: "x" },
      { "@context": "https://schema.org", "@type": "BlogPosting", headline: "" },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 2, name: "x", item: "/rel" },
          { position: 2, name: "" },
        ],
      },
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "Q" }] },
      { "@context": "https://schema.org", "@type": "WebPage", name: "W", url: "https://a.co", datePublished: "yesterday" },
      "nope",
    ]);
    assert.equal(r.ok, false);
    const errors = r.ok ? [] : r.errors;
    for (const re of [
      /\[0\].*@context/,
      /\[1\].*Recipe.*not supported/,
      /\[2\].*headline/,
      /\[2\].*datePublished/,
      /\[3\].*position must be 1/,
      /\[3\].*absolute "item"/,
      /\[3\]: itemListElement\[1\] needs a name/,
      /\[4\].*acceptedAnswer/,
      /\[5\].*ISO 8601/,
      /\[6\].*must be an object/,
    ]) {
      assert.ok(
        errors.some((e) => re.test(e)),
        `${re} in ${JSON.stringify(errors)}`,
      );
    }
    assert.deepEqual(validateJsonLd([]), { ok: false, errors: ["JSON-LD array is empty"] });
  });
  it("isIsoDate", () => {
    for (const d of ["2026-01-02", "2026-01-02T03:04:05Z", "2026-01-02T03:04:05.123+02:00", "2026-01-02T03:04"]) assert.equal(isIsoDate(d), true, d);
    for (const d of ["2026-1-2", "Jan 2 2026", "2026-13-01", "2026-02-30", "", 5]) assert.equal(isIsoDate(d), false, String(d));
  });
});
