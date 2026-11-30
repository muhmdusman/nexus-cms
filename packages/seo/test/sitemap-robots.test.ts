import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRobotsTxt, buildSitemapIndexXml, buildSitemapXml, InvalidStructuredDataError, sanitizeRobotsExtra, splitSitemap } from "../src/index.ts";

describe("sitemap extensions", () => {
  it("writes changefreq, one-decimal priority and image entries", () => {
    const xml = buildSitemapXml([
      {
        loc: "https://a.co/p",
        changefreq: "weekly",
        priority: 0.75,
        images: ["https://cdn.a.co/1.webp?w=1&h=2", "/relative.png", "https://cdn.a.co/1.webp?w=1&h=2"],
      },
    ]);
    assert.match(xml, /xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
    assert.match(
      xml,
      /<changefreq>weekly<\/changefreq><priority>0\.8<\/priority><image:image><image:loc>https:\/\/cdn\.a\.co\/1\.webp\?w=1&amp;h=2<\/image:loc><\/image:image><\/url>/,
    );
    assert.equal((xml.match(/<image:image>/g) ?? []).length, 1, "relative and duplicate images dropped");
  });
  it("omits invalid optional values and the image namespace when unused", () => {
    const xml = buildSitemapXml([
      { loc: "https://a.co/p", changefreq: "sometimes" as "daily", priority: 1.5 },
      { loc: "https://a.co/q", priority: Number.NaN },
      { loc: "https://a.co/r", priority: 0 },
    ]);
    assert.ok(!xml.includes("changefreq") && !xml.includes("xmlns:image"));
    assert.equal((xml.match(/<priority>/g) ?? []).length, 1);
    assert.match(xml, /<priority>0\.0<\/priority>/);
  });
  it("keeps at most 1000 images per URL", () => {
    const xml = buildSitemapXml([{ loc: "https://a.co/p", images: Array.from({ length: 1200 }, (_, i) => `https://cdn.a.co/${i}.png`) }]);
    assert.equal((xml.match(/<image:image>/g) ?? []).length, 1000);
  });
  it("drops locs that contain whitespace or control characters", () => {
    const xml = buildSitemapXml([{ loc: "https://a.co/a\nb" }, { loc: "https://a.co/ok" }]);
    assert.equal((xml.match(/<url>/g) ?? []).length, 1);
  });
  it("is byte-identical to the previous output for plain entries", () => {
    assert.equal(
      buildSitemapXml([{ loc: "https://a.co/" }]),
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://a.co/</loc></url>\n</urlset>\n',
    );
  });
});

describe("sitemap index and splitting", () => {
  it("builds an escaped index with absolute URLs only", () => {
    const xml = buildSitemapIndexXml([
      { loc: "https://a.co/sitemap-1.xml?a=1&b=2", lastmod: "2026-05-06T00:00:00Z" },
      { loc: "/sitemap-2.xml" },
      { loc: "https://a.co/sitemap-3.xml", lastmod: "nope" },
    ]);
    assert.match(xml, /<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.match(xml, /<sitemap><loc>https:\/\/a\.co\/sitemap-1\.xml\?a=1&amp;b=2<\/loc><lastmod>2026-05-06T00:00:00\.000Z<\/lastmod><\/sitemap>/);
    assert.match(xml, /<sitemap><loc>https:\/\/a\.co\/sitemap-3\.xml<\/loc><\/sitemap>/);
    assert.equal((xml.match(/<sitemap>/g) ?? []).length, 2);
  });
  it("splits by count and preserves order", () => {
    const entries = Array.from({ length: 7 }, (_, i) => ({ loc: `https://a.co/${i}` }));
    const chunks = splitSitemap(entries, 3);
    assert.deepEqual(
      chunks.map((c) => c.length),
      [3, 3, 1],
    );
    assert.deepEqual(chunks.flat(), entries);
    assert.deepEqual(splitSitemap([]), []);
    assert.equal(splitSitemap(Array.from({ length: 50_001 }, (_, i) => ({ loc: `https://a.co/${i}` }))).length, 2);
    for (const bad of [0, 50_001, 1.5]) assert.throws(() => splitSitemap(entries, bad), RangeError);
  });
  it("splits by size so no chunk exceeds 50 MB", () => {
    const big = "x".repeat(20_000);
    const entries = Array.from({ length: 3000 }, (_, i) => ({ loc: `https://a.co/${i}/${big}` }));
    const chunks = splitSitemap(entries);
    assert.ok(chunks.length >= 2);
    for (const c of chunks) assert.ok(new TextEncoder().encode(buildSitemapXml(c)).length <= 50 * 1024 * 1024);
  });
  it("buildSitemapIndexXml refuses more than 50,000 sitemaps", () => {
    assert.throws(() => buildSitemapIndexXml(Array.from({ length: 50_001 }, (_, i) => ({ loc: `https://a.co/${i}.xml` }))), InvalidStructuredDataError);
  });
});

describe("robots.txt", () => {
  it("keeps the previous output for the previous options", () => {
    assert.equal(buildRobotsTxt({}), "User-agent: *\nAllow: /\n");
    assert.equal(buildRobotsTxt({ sitemapUrl: "https://a.co/sitemap.xml" }), "User-agent: *\nAllow: /\n\nSitemap: https://a.co/sitemap.xml\n");
    assert.equal(buildRobotsTxt({ disallow: ["/dashboard", "/api"] }), "User-agent: *\nDisallow: /dashboard\nDisallow: /api\n");
  });
  it("supports allow, several sitemaps and extra rules", () => {
    const txt = buildRobotsTxt({
      disallow: ["/api"],
      allow: ["/api/public"],
      sitemapUrl: "https://a.co/s1.xml",
      sitemapUrls: ["https://a.co/s1.xml", "https://a.co/s2.xml", "/rel.xml"],
      extra: "User-agent: GPTBot\nDisallow: /\nnonsense",
    });
    assert.equal(
      txt,
      "User-agent: *\nDisallow: /api\nAllow: /api/public\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: https://a.co/s1.xml\nSitemap: https://a.co/s2.xml\n",
    );
  });
  it("noindexSite blocks everything and ignores rules that could re-open the site", () => {
    assert.equal(
      buildRobotsTxt({ noindexSite: true, allow: ["/"], extra: "User-agent: Googlebot\nAllow: /", sitemapUrl: "https://a.co/s.xml" }),
      "User-agent: *\nDisallow: /\n\nSitemap: https://a.co/s.xml\n",
    );
  });
  it("cannot be injected through paths or sitemap URLs", () => {
    const txt = buildRobotsTxt({ disallow: ["/ok", "/x\nUser-agent: *\nAllow: /evil", "no-slash"], sitemapUrl: "https://a.co/s.xml\nDisallow: /" });
    assert.equal(txt, "User-agent: *\nDisallow: /ok\n");
  });
});

describe("sanitizeRobotsExtra", () => {
  it("keeps grammar lines, canonicalizes names and counts dropped lines", () => {
    const r = sanitizeRobotsExtra(
      "user-agent: GPTBot\r\nDISALLOW: /private # secret\n\n\n<script>alert(1)</script>\nSitemap: /relative.xml\nSitemap: https://a.co/s.xml\nCrawl-delay: 10\nCrawl-delay: soon\nDisallow:\n# comment\nHost: a.co",
    );
    assert.equal(r.text, "User-agent: GPTBot\nDisallow: /private # secret\n\nSitemap: https://a.co/s.xml\nCrawl-delay: 10\nDisallow:\n# comment");
    assert.equal(r.dropped, 4);
  });
  it("strips control and invisible characters", () => {
    assert.deepEqual(sanitizeRobotsExtra("Disallow: /a\u0007b\u200b\nUser-agent: *\u0000"), { text: "Disallow: /ab\nUser-agent: *", dropped: 0 });
  });
  it("limits output to 5000 characters without cutting a line", () => {
    const r = sanitizeRobotsExtra(Array.from({ length: 1000 }, (_, i) => `Disallow: /p${i}`).join("\n"));
    assert.ok(r.text.length <= 5000);
    assert.ok(r.text.split("\n").every((l) => /^Disallow: \/p\d+$/.test(l)));
    assert.equal(r.dropped, 1000 - r.text.split("\n").length);
  });
  it("handles empty input", () => {
    assert.deepEqual(sanitizeRobotsExtra(""), { text: "", dropped: 0 });
  });
});
