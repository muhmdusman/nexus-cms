import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyTitleTemplate,
  buildAppRobotsTxt,
  buildRssXml,
  classifyFieldValue,
  humanizeKey,
  pageCount,
  parsePageParam,
  redirectTarget,
  siteBasePath,
  siteHref,
  siteRobotsRules,
  withPage,
  xmlText,
} from "./public-site.ts";

const base = siteBasePath("acme", "blog");

describe("siteHref", () => {
  it("prefixes site-relative paths and keeps absolute links", () => {
    assert.equal(base, "/s/acme/blog");
    assert.equal(siteHref(base, "/"), "/s/acme/blog");
    assert.equal(siteHref(base, "/about"), "/s/acme/blog/about");
    assert.equal(siteHref(base, "/category/news?x=1#top"), "/s/acme/blog/category/news?x=1#top");
    assert.equal(siteHref(base, "https://example.com/a"), "https://example.com/a");
    assert.equal(siteHref(base, "mailto:hi@example.com"), "mailto:hi@example.com");
  });
  it("rejects unsafe or ambiguous links", () => {
    assert.equal(siteHref(base, "//evil.example"), null);
    assert.equal(siteHref(base, "/\\evil.example"), null);
    assert.equal(siteHref(base, "javascript:alert(1)"), null);
    assert.equal(siteHref(base, "about"), null);
  });
});

describe("redirectTarget", () => {
  it("makes relative destinations site-relative and maps status to permanence", () => {
    assert.deepEqual(redirectTarget(base, "/new", 301), { location: "/s/acme/blog/new", permanent: true });
    assert.deepEqual(redirectTarget(base, "/", 308), { location: "/s/acme/blog", permanent: true });
    assert.deepEqual(redirectTarget(base, "/tmp", 302), { location: "/s/acme/blog/tmp", permanent: false });
    assert.deepEqual(redirectTarget(base, "/tmp", 307), { location: "/s/acme/blog/tmp", permanent: false });
  });
  it("keeps absolute http(s) destinations and rejects others", () => {
    assert.deepEqual(redirectTarget(base, "https://other.example/x", 301), { location: "https://other.example/x", permanent: true });
    assert.equal(redirectTarget(base, "//other.example/x", 301), null);
    assert.equal(redirectTarget(base, "javascript:alert(1)", 302), null);
    assert.equal(redirectTarget(base, "ftp://x.example", 302), null);
  });
});

describe("title template and pagination", () => {
  it("applies %s templates", () => {
    assert.equal(applyTitleTemplate("%s | Acme", "Hello"), "Hello | Acme");
    assert.equal(applyTitleTemplate("", "Hello"), "Hello");
    assert.equal(applyTitleTemplate("Acme", "Hello"), "Hello");
    assert.equal(applyTitleTemplate(undefined, "Hello"), "Hello");
  });
  it("parses page parameters strictly", () => {
    assert.equal(parsePageParam(undefined), 1);
    assert.equal(parsePageParam("3"), 3);
    assert.equal(parsePageParam(["2", "5"]), 2);
    for (const bad of ["0", "-1", "1.5", "abc", "01", "99999", ""]) assert.equal(parsePageParam(bad), null, bad);
    assert.equal(pageCount(0, 10), 1);
    assert.equal(pageCount(21, 10), 3);
    assert.equal(withPage("/s/a/b", 1), "/s/a/b");
    assert.equal(withPage("/s/a/b", 2), "/s/a/b?page=2");
  });
});

describe("robots", () => {
  it("prefixes Allow/Disallow rules for all crawlers and drops other groups and directives", () => {
    const extra = [
      "Disallow: /private # secret",
      "Allow: /private/ok",
      "Disallow:",
      "Crawl-delay: 5",
      "Sitemap: https://x.example/s.xml",
      "Disallow: *.pdf",
      "",
      "User-agent: GPTBot",
      "Disallow: /",
      "",
      "User-agent: Googlebot",
      "User-agent: *",
      "Disallow: /drafts",
    ].join("\n");
    assert.deepEqual(siteRobotsRules(base, extra), [
      "Disallow: /s/acme/blog/private",
      "Allow: /s/acme/blog/private/ok",
      "Disallow: /s/acme/blog/*.pdf",
      "Disallow: /s/acme/blog/drafts",
    ]);
  });
  it("drops invalid lines through the sanitizer", () => {
    assert.deepEqual(siteRobotsRules(base, "Disallow: /a b\n<script>\nDisallow: /ok"), ["Disallow: /s/acme/blog/ok"]);
  });
  it("builds the application robots.txt", () => {
    const txt = buildAppRobotsTxt("https://cms.example/", [
      { orgSlug: "acme", siteSlug: "blog", noindex: false, robotsExtra: "Disallow: /tmp" },
      { orgSlug: "acme", siteSlug: "hidden", noindex: true, robotsExtra: "Allow: /x" },
    ]);
    assert.equal(
      txt,
      [
        "User-agent: *",
        "Disallow: /dashboard",
        "Disallow: /api",
        "Disallow: /preview",
        "Disallow: /auth",
        "Disallow: /s/acme/blog/tmp",
        "Disallow: /s/acme/hidden/",
        "Disallow: /s/acme/hidden$",
        "",
        "Sitemap: https://cms.example/s/acme/blog/sitemap.xml",
        "",
      ].join("\n"),
    );
  });
});

describe("rss", () => {
  it("escapes values and removes invalid XML characters", () => {
    assert.equal(xmlText(`a<b>&"c'\u0001`), "a&lt;b&gt;&amp;&quot;c&apos;");
    const xml = buildRssXml({
      title: "Acme & Co",
      siteUrl: "https://cms.example/s/acme/blog",
      feedUrl: "https://cms.example/s/acme/blog/feed.xml",
      description: "",
      language: "en",
      items: [{ title: "</title><script>", url: "https://cms.example/s/acme/blog/a?b=1&c=2", description: "Hi <b>", publishedAt: "2025-01-02T03:04:05.000Z" }],
    });
    assert.match(xml, /<title>Acme &amp; Co<\/title>/);
    assert.match(xml, /<title>&lt;\/title&gt;&lt;script&gt;<\/title>/);
    assert.match(xml, /<link>https:\/\/cms\.example\/s\/acme\/blog\/a\?b=1&amp;c=2<\/link>/);
    assert.match(xml, /<pubDate>Thu, 02 Jan 2025 03:04:05 GMT<\/pubDate>/);
    assert.match(xml, /<description>Hi &lt;b&gt;<\/description>/);
    assert.match(xml, /<language>en<\/language>/);
    assert.ok(!xml.includes("<script>"));
  });
});

describe("custom field values", () => {
  it("classifies scalars safely", () => {
    assert.deepEqual(classifyFieldValue("<b>x</b>"), { kind: "text", value: "<b>x</b>" });
    assert.deepEqual(classifyFieldValue("https://a.example"), { kind: "url", value: "https://a.example" });
    assert.deepEqual(classifyFieldValue("javascript:alert(1)"), { kind: "text", value: "javascript:alert(1)" });
    assert.deepEqual(classifyFieldValue("2025-01-02"), { kind: "date", value: "2025-01-02" });
    assert.deepEqual(classifyFieldValue("0B6F8C1E-1111-4111-8111-111111111111"), { kind: "ref", id: "0b6f8c1e-1111-4111-8111-111111111111" });
    assert.deepEqual(classifyFieldValue(3), { kind: "text", value: "3" });
    assert.deepEqual(classifyFieldValue(false), { kind: "text", value: "No" });
    assert.deepEqual(classifyFieldValue(["a", { x: 1 }, ["b"]]), { kind: "list", items: [{ kind: "text", value: "a" }] });
    assert.equal(classifyFieldValue({ a: 1 }), null);
    assert.equal(classifyFieldValue(""), null);
    assert.equal(classifyFieldValue(Number.NaN), null);
  });
  it("humanizes keys", () => {
    assert.equal(humanizeKey("publishedOn"), "Published on");
    assert.equal(humanizeKey("price_eur"), "Price eur");
  });
});
