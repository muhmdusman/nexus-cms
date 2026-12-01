import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  blogPostingJsonLd,
  breadcrumbListJsonLd,
  buildPageMetadata,
  buildRobotsTxt,
  buildSitemapXml,
  InvalidStructuredDataError,
  isAbsoluteHttpUrl,
  serializeJsonLd,
} from "../src/index.ts";

const base = { title: "My Post", pageUrl: "https://example.com/s/o/s/my-post", siteName: "Site" };

describe("buildPageMetadata", () => {
  it("falls back to the page title and URL, and defaults to indexable", () => {
    const m = buildPageMetadata(base);
    assert.equal(m.title, "My Post");
    assert.equal(m.canonical, base.pageUrl);
    assert.deepEqual(m.robots, { index: true, follow: true });
    assert.equal(m.description, undefined);
    assert.equal((m.twitter as { card: string }).card, "summary");
  });

  it("uses SEO overrides, honors noindex, and trims long descriptions", () => {
    const m = buildPageMetadata({
      ...base,
      seoTitle: "  Custom  ",
      metaDescription: "d".repeat(500),
      canonicalUrl: "https://canonical.example/x",
      robotsIndex: false,
      robotsFollow: false,
      imageUrl: "https://cdn.example/i.webp",
      imageAlt: "Alt",
    });
    assert.equal(m.title, "Custom");
    assert.equal(m.canonical, "https://canonical.example/x");
    assert.deepEqual(m.robots, { index: false, follow: false });
    assert.equal(m.description?.length, 300);
    assert.equal((m.twitter as { card: string }).card, "summary_large_image");
    assert.deepEqual((m.openGraph as { images: unknown[] }).images, [{ url: "https://cdn.example/i.webp", alt: "Alt" }]);
  });

  it("ignores unusable canonical and image URLs instead of emitting them", () => {
    const m = buildPageMetadata({ ...base, canonicalUrl: "javascript:alert(1)", imageUrl: "/relative.png" });
    assert.equal(m.canonical, base.pageUrl);
    assert.equal((m.openGraph as { images?: unknown }).images, undefined);
  });
});

describe("structured data", () => {
  const post = { headline: "A headline", url: "https://example.com/p", datePublished: "2026-01-02T03:04:05Z", publisherName: "Pub" };

  it("builds BlogPosting with required fields and normalized dates", () => {
    const ld = blogPostingJsonLd({ ...post, description: "d", imageUrls: ["https://cdn.example/a.webp", "not a url"], authorName: "Ada" });
    assert.equal(ld["@type"], "BlogPosting");
    assert.deepEqual(ld.image, ["https://cdn.example/a.webp"]);
    assert.equal(ld.datePublished, "2026-01-02T03:04:05.000Z");
    assert.equal(ld.dateModified, "2026-01-02T03:04:05.000Z", "modified defaults to published");
    assert.deepEqual(ld.author, { "@type": "Person", name: "Ada" });
  });

  it("refuses to emit incomplete or misleading data", () => {
    assert.throws(() => blogPostingJsonLd({ ...post, headline: "  " }), InvalidStructuredDataError);
    assert.throws(() => blogPostingJsonLd({ ...post, headline: "x".repeat(111) }), InvalidStructuredDataError);
    assert.throws(() => blogPostingJsonLd({ ...post, url: "/relative" }), InvalidStructuredDataError);
    assert.throws(() => blogPostingJsonLd({ ...post, datePublished: "yesterday-ish" }), InvalidStructuredDataError);
    assert.throws(() => breadcrumbListJsonLd([]), InvalidStructuredDataError);
    assert.throws(() => breadcrumbListJsonLd([{ name: "", url: "https://a.co" }]), InvalidStructuredDataError);
  });

  it("builds a numbered BreadcrumbList", () => {
    const ld = breadcrumbListJsonLd([
      { name: "Home", url: "https://a.co" },
      { name: "Post", url: "https://a.co/p" },
    ]);
    assert.deepEqual(
      (ld.itemListElement as Array<{ position: number }>).map((i) => i.position),
      [1, 2],
    );
  });

  it("serializeJsonLd cannot be broken out of a script element", () => {
    const out = serializeJsonLd(blogPostingJsonLd({ ...post, headline: "</script><script>alert(1)</script>" }));
    assert.ok(!out.includes("</script"), out);
    assert.ok(!out.includes("<"), out);
    assert.equal(JSON.parse(out).headline, "</script><script>alert(1)</script>", "round-trips to the original value");
    assert.ok(!serializeJsonLd({ a: "\u2028\u2029" }).includes("\u2028"));
  });
});

describe("sitemap and robots", () => {
  it("escapes URLs, drops invalid ones, and formats lastmod", () => {
    const xml = buildSitemapXml([
      { loc: "https://a.co/p?x=1&y=2", lastmod: "2026-05-06T00:00:00Z" },
      { loc: "javascript:alert(1)" },
      { loc: "https://a.co/q" },
    ]);
    assert.match(xml, /<loc>https:\/\/a\.co\/p\?x=1&amp;y=2<\/loc><lastmod>2026-05-06T00:00:00\.000Z<\/lastmod>/);
    assert.ok(!xml.includes("javascript"));
    assert.equal((xml.match(/<url>/g) ?? []).length, 2);
  });

  it("refuses more than 50,000 URLs in one file", () => {
    assert.throws(() => buildSitemapXml(Array.from({ length: 50_001 }, (_, i) => ({ loc: `https://a.co/${i}` }))), InvalidStructuredDataError);
  });

  it("builds robots.txt", () => {
    assert.equal(buildRobotsTxt({ sitemapUrl: "https://a.co/sitemap.xml" }), "User-agent: *\nAllow: /\n\nSitemap: https://a.co/sitemap.xml\n");
    assert.equal(buildRobotsTxt({ disallow: ["/dashboard", "/api"] }), "User-agent: *\nDisallow: /dashboard\nDisallow: /api\n");
  });

  it("isAbsoluteHttpUrl", () => {
    assert.equal(isAbsoluteHttpUrl("https://a.co"), true);
    for (const v of ["ftp://a.co", "//a.co", "a.co", "", null, 5]) assert.equal(isAbsoluteHttpUrl(v), false);
  });
});
