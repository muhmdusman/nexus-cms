# @nexus-cms/seo

Framework-independent SEO helpers for NEXUS CMS: page metadata, JSON-LD, sitemaps, robots.txt, redirects and an
on-page analyzer. Pure TypeScript with no runtime dependencies and no access to the database, auth or Next.js.

Rule for everything in this package: never emit invalid or misleading data. Missing or invalid **required** data
throws `InvalidStructuredDataError`. Unusable **optional** data (a relative image URL, a malformed language tag) is
left out. Analyzer messages describe what was measured; they never promise ranking changes.

```sh
npm test          # node --test "test/**/*.test.ts" (Node 22.18+ runs TypeScript directly)
npm run typecheck # tsc -p .
```

## Layout

| File               | Contents                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `src/core.ts`      | `InvalidStructuredDataError`, `JsonLd`, `isAbsoluteHttpUrl`, `isSafeAbsoluteUrl`, `isIsoDate` |
| `src/metadata.ts`  | `buildPageMetadata`                                                                           |
| `src/jsonld.ts`    | JSON-LD builders, `serializeJsonLd`, `validateJsonLd`                                         |
| `src/sitemap.ts`   | `buildSitemapXml`, `buildSitemapIndexXml`, `splitSitemap`                                     |
| `src/robots.ts`    | `buildRobotsTxt`, `sanitizeRobotsExtra`                                                       |
| `src/redirects.ts` | `normalizePath`, `validateRedirect`, `resolveRedirectChain`, `slugSuggestions`                |
| `src/analyze.ts`   | `analyzeSeo` and its helpers                                                                  |
| `src/text.ts`      | internal text helpers (accent folding, tokenizing, stop words); not re-exported               |

Everything is exported from `@nexus-cms/seo`.

## URLs and dates

- `isAbsoluteHttpUrl(value: unknown): value is string`: true for absolute `http:`/`https:` URLs only.
- `isSafeAbsoluteUrl(value: unknown): value is string`: the same, and also no whitespace or control characters. The
  URL parser silently strips newlines, so text formats (robots.txt, XML) use this stricter check.
- `isIsoDate(value: unknown): value is string`: strict ISO 8601 date or date-time; rejects impossible dates such as
  `2026-02-31`.

```ts
isAbsoluteHttpUrl("https://a.co"); // true
isAbsoluteHttpUrl("//a.co"); // false
isSafeAbsoluteUrl("https://a.co/\nx"); // false
isIsoDate("2026-01-02T03:04:05Z"); // true
```

## Page metadata

`buildPageMetadata(input: PageSeoInput): PageMetadata` returns title, description, canonical, robots, Open Graph and
Twitter data. The SEO title falls back to the title, the canonical to `pageUrl`; descriptions are cut to 300
characters; non-absolute canonical or image URLs are ignored.

```ts
const meta = buildPageMetadata({ title: "My post", pageUrl: "https://a.co/p", siteName: "Site", robotsIndex: false });
// meta.robots -> { index: false, follow: true }
```

## Structured data (JSON-LD)

Supported types: `SUPPORTED_JSONLD_TYPES` = Article, BlogPosting, Organization, Person, Product, BreadcrumbList,
WebSite, WebPage, CollectionPage, FAQPage. Every builder returns a `JsonLd` object with
`"@context": "https://schema.org"`.

| Builder                                                                                                 | Required (throws)                                                                                                  | Optional (omitted when unusable)                                                                                                        |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `articleJsonLd(input: ArticleInput)`                                                                    | `headline` (1-110 chars), absolute `url`, parseable `datePublished` / `dateModified`                               | `type` (`"BlogPosting"` default or `"Article"`), `description`, `imageUrls`, `authors: {name, url?}[]` or `authorName`, `publisherName` |
| `blogPostingJsonLd(input: BlogPostingInput)`                                                            | as above                                                                                                           | wrapper for `articleJsonLd({ ...input, type: "BlogPosting" })`                                                                          |
| `breadcrumbListJsonLd(items: {name, url}[])`                                                            | at least one item; every item has a name and absolute URL                                                          |                                                                                                                                         |
| `websiteJsonLd({ name, url, description?, inLanguage? })`                                               | name, absolute url                                                                                                 | description, BCP 47 `inLanguage`                                                                                                        |
| `organizationJsonLd({ name, url, logoUrl?, sameAs? })`                                                  | name, absolute url                                                                                                 | absolute `logoUrl` (as `logo`), `sameAs` (non-absolute entries dropped, deduplicated)                                                   |
| `personJsonLd({ name, url?, description?, imageUrl?, jobTitle?, sameAs? })`                             | name                                                                                                               | the rest                                                                                                                                |
| `webPageJsonLd({ name, url, description?, datePublished?, dateModified?, breadcrumbId?, inLanguage? })` | name, absolute url; dates must be strict ISO 8601 when given and `dateModified` must not be before `datePublished` | description, absolute `breadcrumbId` (as `breadcrumb: {"@id"}`), `inLanguage`                                                           |
| `collectionPageJsonLd({ name, url, description? })`                                                     | name, absolute url                                                                                                 | description                                                                                                                             |
| `faqPageJsonLd(items: {question, answer}[])`                                                            | non-empty input with at least one item whose trimmed question and answer are non-empty                             | items are trimmed, empty ones dropped, at most `FAQ_MAX_ITEMS` (100) kept                                                               |

Article dates accept anything `Date.parse` understands (kept for compatibility) and are emitted as ISO 8601 UTC.
With one author, `author` is a Person object; with several, an array. An empty `publisherName` omits `publisher`.

```ts
const ld = [
  articleJsonLd({
    type: "Article",
    headline: "Sourdough at home",
    url: "https://a.co/p",
    datePublished: "2026-01-02T03:04:05Z",
    authors: [{ name: "Ada", url: "https://a.co/authors/ada" }, { name: "Grace" }],
    publisherName: "Bakery",
  }),
  breadcrumbListJsonLd([
    { name: "Home", url: "https://a.co" },
    { name: "Sourdough at home", url: "https://a.co/p" },
  ]),
  faqPageJsonLd([{ question: "How long?", answer: "About 24 hours." }]),
];
```

### `serializeJsonLd(data: JsonLd | JsonLd[]): string`

JSON for an inline `<script type="application/ld+json">`. `<`, `>`, `&`, U+2028 and U+2029 are written as unicode
escapes so a value like `</script>` cannot close the element.

### `validateJsonLd(data: unknown): { ok: true } | { ok: false; errors: string[] }`

Checks one object or an array before rendering: `@context` is `https://schema.org`, `@type` is supported, and the
required properties per type are present (headline + ISO `datePublished` for articles; name for Organization/Person;
name + one of offers/review/aggregateRating for Product; numbered items for BreadcrumbList; name + absolute url for
WebSite/WebPage/CollectionPage; Questions with accepted answers for FAQPage). Errors are prefixed with `$` or `[index]`.

```ts
const result = validateJsonLd(ld);
if (!result.ok) console.warn(result.errors);
```

## Sitemaps

- `buildSitemapXml(entries: SitemapEntry[]): string`. `SitemapEntry` is `{ loc, lastmod?, changefreq?, priority?, images? }`.
  Entries with a non-absolute `loc` are dropped. `changefreq` must be one of `CHANGEFREQ_VALUES`; `priority` must be
  0.0-1.0 and is written with one decimal; `images` keeps absolute URLs only (deduplicated, at most 1000). The
  `xmlns:image` namespace is declared only when an entry has images. Throws above 50,000 entries.
- `buildSitemapIndexXml(sitemaps: { loc: string; lastmod?: string }[]): string`. Escaped, absolute URLs only, at most 50,000.
- `splitSitemap<T extends SitemapEntry>(entries: readonly T[], maxPerFile = 50000): T[][]`. Chunks of at most
  `maxPerFile` (1-50,000) entries that also stay under 50 MB of XML each. Order preserved; `[]` for no entries.

```ts
const chunks = splitSitemap(entries);
const files = chunks.map((c) => buildSitemapXml(c));
const index = buildSitemapIndexXml(chunks.map((_, i) => ({ loc: `https://a.co/sitemap-${i + 1}.xml` })));
```

Only pass published, indexable URLs.

## robots.txt

`buildRobotsTxt(options: RobotsOptions): string` with
`{ sitemapUrl?, sitemapUrls?, disallow?, allow?, extra?, noindexSite? }`.

- Output is a `User-agent: *` group with `Disallow` lines, then `Allow` lines, or `Allow: /` when neither is given.
- Paths must start with `/` or `*` and contain no whitespace; others are dropped (this blocks newline injection).
- `extra` is user text from site settings, sanitized with `sanitizeRobotsExtra` and appended after a blank line.
- `noindexSite: true` writes `Disallow: /` and ignores `allow`, `disallow` and `extra`, so extra rules cannot re-open
  the site. robots.txt controls crawling; use a `noindex` robots meta tag for pages that must stay out of results.
- Sitemap URLs (`sitemapUrl` and `sitemapUrls`, deduplicated) must be safe absolute URLs.

```ts
buildRobotsTxt({ disallow: ["/api"], allow: ["/api/public"], sitemapUrl: "https://a.co/sitemap.xml" });
// User-agent: *
// Disallow: /api
// Allow: /api/public
//
// Sitemap: https://a.co/sitemap.xml
```

`sanitizeRobotsExtra(text: string): { text: string; dropped: number }` keeps only `User-agent`, `Allow`, `Disallow`,
`Crawl-delay` (number), `Sitemap` (absolute URL) and `#` comment lines. It removes control and invisible formatting
characters, writes directive names in canonical case, collapses blank lines, and stops before the output exceeds
5,000 characters (`ROBOTS_EXTRA_MAX_CHARS`). `dropped` counts non-blank lines that were not kept.

```ts
sanitizeRobotsExtra("user-agent: GPTBot\ndisallow: /\n<script>");
// { text: "User-agent: GPTBot\nDisallow: /", dropped: 1 }
```

## Redirects and slugs

- `normalizePath(input: string): string | null`. Canonical site path for redirect matching: leading `/`, no trailing
  slash (except `/`), `//` collapsed, `.` segments removed, query and fragment dropped, spaces and non-ASCII
  percent-encoded, percent-escape hex lowercased. Returns `null` for `..` segments (also encoded), control
  characters, backslashes, `//host`, schemes such as `http:` or `javascript:`, malformed `%` escapes, and more than
  2048 characters. Letter case of the path itself is kept.
- `validateRedirect({ source, destination, type }): { ok: true; value: ValidRedirect } | { ok: false; error: string }`.
  Source must normalize; destination is a normalized site path or a safe absolute http(s) URL (kept as given); type
  is 301, 302, 307 or 308 (numeric strings accepted); source and destination must differ.
- `resolveRedirectChain(start, lookup, maxHops = 5)`. Follows site-path destinations, calling `lookup` with
  normalized paths, and stops at absolute URLs. Returns `{ destination, type, hops }`, `{ loop: true, reason: "cycle" }`,
  `{ loop: true, reason: "max-hops" }` (more than `maxHops` hops needed), or `null` (no redirect, invalid start, or an
  invalid destination in the chain). The combined `type` is the common type when all hops agree, else 301 when all
  are permanent, else 302.
- `slugSuggestions(title: string): string[]`. Up to 3 candidates (5, 4 and 3 words) with stop words removed,
  accents folded, lowercase ASCII and hyphens, at most 75 characters each. Empty when the title has no ASCII letters
  or digits after folding.

```ts
normalizePath("/Blog//Post/?utm=x"); // "/Blog/Post"
validateRedirect({ source: "/old", destination: "/new", type: 301 }); // { ok: true, value: {...} }
resolveRedirectChain("/a", (p) => rules.get(p) ?? null);
slugSuggestions("The Ultimate Guide to Baking Crème Brûlée at Home");
// ["ultimate-guide-baking-creme-brulee", "ultimate-guide-baking-creme", "ultimate-guide-baking"]
```

## On-page analyzer

`analyzeSeo(input: SeoAnalysisInput): SeoAnalysis` returns `{ score, findings, readability }`. Each finding is
`{ id, severity: "problem" | "improvement" | "good", message, fix? }`; every non-good finding has a `fix`. Checks
that do not apply produce no finding.

| id                                                                                          | When                                                                                          | Severity                        |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------- |
| `noindex`                                                                                   | `robotsIndex === false`                                                                       | problem                         |
| `title-missing`                                                                             | effective title (`seoTitle` or `title`) empty                                                 | problem                         |
| `title-length`                                                                              | outside 30-60 characters                                                                      | improvement                     |
| `description-missing`                                                                       | no meta description                                                                           | improvement                     |
| `description-length`                                                                        | outside 70-160 characters                                                                     | improvement                     |
| `slug-quality`                                                                              | > 75 chars, > 6 words, numbers only, stop words only, missing focus keyword words; empty slug | improvement; problem when empty |
| `headings-h1`                                                                               | an H1 in the body                                                                             | problem                         |
| `headings-order`                                                                            | a skipped level (the page title counts as H1, so content starting at H3 is a skip)            | improvement                     |
| `headings-none`                                                                             | more than 300 words and no headings                                                           | improvement                     |
| `images-alt`                                                                                | images with null or blank alt (counted)                                                       | improvement                     |
| `images-none`                                                                               | post over 600 words without images                                                            | improvement                     |
| `links-internal` / `links-external`                                                         | no internal / external links (not for author, category, tag)                                  | improvement                     |
| `links-empty-text`                                                                          | links with empty text, "here" or "click here"                                                 | improvement                     |
| `content-length`                                                                            | under 100 words problem, under 300 improvement (not for author, category, tag)                | problem / improvement           |
| `keyword-title`, `keyword-description`, `keyword-intro`, `keyword-headings`, `keyword-slug` | focus keyword missing there                                                                   | improvement                     |
| `keyword-density`                                                                           | below 0.5% improvement, above 3% problem (stuffing)                                           | improvement / problem           |
| `duplicate-title`, `duplicate-description`                                                  | `duplicates.titles` / `.descriptions` > 0                                                     | problem                         |
| `readability-sentences`                                                                     | English text with more than 25% of sentences over 25 words                                    | improvement                     |

Details:

- `contentType` defaults to `"post"`.
- Keyword matching is case- and accent-insensitive and matches whole words (`"crème brûlée"` matches "Creme
  Brulee"). The slug check ignores stop words in the keyword. Density = occurrences x keyword word count / words.
- The intro is the first 100 words or the first 10% of the text, whichever is longer.
- Links: relative URLs and URLs whose host equals `siteHost` (or the host of `url`; `www.` ignored) are internal.
  `#anchors`, `mailto:`, `tel:` and `javascript:` links are not counted as internal or external.
- Readability is computed only for text that looks English (mostly ASCII letters and at least 15% common English
  function words); otherwise all three readability fields are `null`. Flesch Reading Ease uses a vowel-group
  syllable estimate and is clamped to 0-100.
- Score: `round(100 * Σ(weight × value) / Σ(weight))` over all findings, with good = 1, improvement = 0.5,
  problem = 0 and per-check weights in `CHECK_WEIGHTS`. `scoreFindings(findings)` exposes the formula.

```ts
const result = analyzeSeo({
  title: "Sourdough bread at home",
  metaDescription: "A practical guide…",
  slug: "sourdough-bread",
  focusKeyword: "sourdough bread",
  siteHost: "a.co",
  text,
  wordCount: 850,
  headings: [{ level: 2, text: "Making sourdough bread" }],
  images: [{ alt: "A loaf" }],
  links: [{ href: "/flour", text: "choosing flour" }],
  duplicates: { titles: 0, descriptions: 0 },
});
result.score; // 0-100
result.findings.filter((f) => f.severity !== "good"); // what to fix
```

Also exported: `countSyllables(word)`, `looksEnglish(text)`, and the threshold constants (`TITLE_MIN`, `TITLE_MAX`,
`DESCRIPTION_MIN`, `DESCRIPTION_MAX`, `SLUG_MAX_LENGTH`, `SLUG_MAX_WORDS`, `KEYWORD_DENSITY_MIN`,
`KEYWORD_DENSITY_MAX`, `LONG_SENTENCE_WORDS`, `LONG_SENTENCES_MAX_RATIO`).

Limitations: tokenizing uses Unicode letter runs, so keyword matching in languages written without spaces (Chinese,
Japanese) is approximate; the syllable estimate and sentence splitting are heuristics.
