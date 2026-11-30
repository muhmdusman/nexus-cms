# SEO

The SEO functions (analyzer, metadata, JSON-LD, sitemaps, robots rules, redirect validation) are in `@nexus-cms/seo` (`packages/seo`, see its [README](../packages/seo/README.md)). The public site that uses them is in `apps/web/src/app/s/[org]/[site]` and `apps/web/src/components/site`.

## Public URLs

Each website is served by the app under `/s/<org-slug>/<site-slug>`:

| URL                               | Content                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `/s/<org>/<site>`                 | Home: the entry chosen as home page in the settings, or the latest posts                                               |
| `/s/<org>/<site>/<slug>`          | A post, page or landing page                                                                                           |
| `/s/<org>/<site>/<prefix>/<slug>` | An entry of a type with a URL prefix, for example `/category/news`, `/tag/release`, `/author/jane`, `/products/widget` |
| `/s/<org>/<site>/sitemap.xml`     | Sitemap                                                                                                                |
| `/s/<org>/<site>/feed.xml`        | RSS feed                                                                                                               |
| `/robots.txt`                     | One file for the whole app                                                                                             |

Details:

- Paths have one or two segments of lowercase letters, digits and hyphens. Matching is case-insensitive.
- Category, tag and author pages list the published posts that reference them, and the home page lists the latest posts. These listings are paginated with `?page=N` (`settings.postsPerPage`, default 10). Page 1 has no parameter. An invalid or out-of-range page answers 404.
- Only entries in locale `en` are reachable by path. Entries in other locales are not routed.
- Custom domains are not served. The `site_domains` table and `resolve_site()` exist in the schema but nothing uses them.
- Public pages are rendered on every request (`dynamic = "force-dynamic"`). Sitemap, feed and robots responses send `Cache-Control: public, max-age=300`. Put a CDN or reverse-proxy cache in front if you need more.
- Canonical and absolute URLs use `NEXUS_APP_URL`.

## Metadata

For each entry page the app emits title, description, canonical link, robots meta, Open Graph and Twitter tags, and an RSS `<link rel="alternate">`.

| Tag         | Source, in order of preference                                                                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title       | SEO title as written; otherwise the entry title through the site's **title template** (`%s` is replaced, default `%s \| <site name>`). Listing pages after page 1 add " (page N)". |
| Description | SEO meta description → entry summary → the entry's `description` field → site default description → site description. Trimmed to 300 characters.                                   |
| Canonical   | The entry's canonical URL (if absolute http(s), page 1 only) → the page URL. An entry used as home page is canonical at the site root.                                             |
| Robots      | `noindex, nofollow` for the whole site when **Hide this site from search engines** is on; otherwise the entry's index and follow switches.                                         |
| Open Graph  | type `article` for posts (with published and modified times), `website` otherwise; image = social image → featured image → site default social image (largest WebP variant).       |
| Twitter     | `summary_large_image` when there is an image, otherwise `summary`.                                                                                                                 |

The home page title is the site name. Unknown paths answer 404 with `noindex`.

### Site SEO settings

On the website settings page:

- **Title template** (up to 120 characters)
- **Default description** (up to 300)
- **Default social image**
- **Hide this site from search engines** (`noindexSite`)
- **Extra robots.txt rules** (up to 5000 characters)
- **Organization name** (up to 120) and **sameAs** profile URLs (up to 10), used in JSON-LD

### Entry SEO fields

In the editor's SEO panel: SEO title (200), meta description (500), focus keyword (100), canonical URL (absolute `http(s)://`, 2048), index and follow switches, social image. They are stored in `seo_metadata` and frozen into the published version.

## Analyzer

`analyzeSeo` runs in the editor on every change and shows a score from 0 to 100 with findings grouped into Problems, Improvements and Good. The score is the weighted average of all findings, where good counts 1, improvement 0.5 and problem 0. The badge is green from 80, amber from 50.

| Check                                                                                       | What it looks at                                                                                                               |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `noindex`                                                                                   | The page is set to noindex                                                                                                     |
| `title-missing`, `title-length`                                                             | SEO title (or title) present and 30-60 characters                                                                              |
| `description-missing`, `description-length`                                                 | Meta description present and 70-160 characters                                                                                 |
| `slug-quality`                                                                              | Slug at most 75 characters and 6 words, not only numbers or stop words, contains the focus keyword                             |
| `headings-h1`                                                                               | No H1 in the body (the title is the H1)                                                                                        |
| `headings-order`                                                                            | No skipped heading levels                                                                                                      |
| `headings-none`                                                                             | Texts over 300 words have headings                                                                                             |
| `images-alt`, `images-none`                                                                 | Images have alt text; posts over 600 words have an image                                                                       |
| `links-internal`, `links-external`, `links-empty-text`                                      | At least one internal and one external link; no empty or "click here" link text (not checked for categories, tags and authors) |
| `content-length`                                                                            | At least 300 words (under 100 is a problem; not checked for categories, tags and authors)                                      |
| `keyword-title`, `keyword-description`, `keyword-intro`, `keyword-headings`, `keyword-slug` | Focus keyword in title, description, the first 10 % (at least 100 words), an H2-H6 and the slug                                |
| `keyword-density`                                                                           | 0.5 %-3 %                                                                                                                      |
| `duplicate-title`, `duplicate-description`                                                  | Other entries of the site use the same SEO title or description                                                                |
| `readability-sentences`                                                                     | For English text: at most 25 % of sentences longer than 25 words                                                               |

The title check measures the SEO title or entry title without the site's title template.

## Structured data (JSON-LD)

Each page emits one `<script type="application/ld+json">` with a nonce. Values are escaped so the script cannot be broken out of.

| Page                             | Types                                                                                                                                               |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Post                             | `BlogPosting` (headline, description, image, dates, authors as `Person`, publisher `Organization`), `BreadcrumbList` (site → first category → post) |
| Category, tag                    | `CollectionPage`, `BreadcrumbList`                                                                                                                  |
| Author                           | `Person` (name, description, image from the photo field, job title, website as `sameAs`), `BreadcrumbList`                                          |
| Page, landing page, custom types | `WebPage`, `BreadcrumbList`                                                                                                                         |
| Any page with FAQ blocks         | `FAQPage` (up to 100 questions, from inline and reusable `faq` blocks)                                                                              |
| Home (post list)                 | `WebSite` and `Organization` (name, logo, `sameAs`)                                                                                                 |
| Home (chosen entry)              | The entry's types plus `WebSite` and `Organization`                                                                                                 |

## Sitemap

`/s/<org>/<site>/sitemap.xml`:

- Lists the home URL and every live entry whose content type is enabled in the sitemap settings and that is not set to noindex. All six built-in types are enabled for new websites; change the list on the SEO page.
- `<lastmod>` is the time of the latest publish. Each URL can include its featured image (`<image:image>`).
- Above 50,000 URLs or 50 MB the response becomes a sitemap index pointing at `sitemap.xml?page=N`. The database query returns at most 50,000 entries, so in practice one file is served and entries beyond that are left out.
- Hidden sites (`noindexSite`) answer 404.

## robots.txt

The app serves a single `/robots.txt` for every website, built from `list_public_robots()`:

```
User-agent: *
Disallow: /dashboard
Disallow: /api
Disallow: /preview
Disallow: /auth
Disallow: /s/acme/private-site/
Disallow: /s/acme/private-site$
Disallow: /s/acme/blog/drafts-archive

Sitemap: https://cms.example.com/s/acme/blog/sitemap.xml
```

- Hidden sites get `Disallow: /s/<org>/<site>/` and `Disallow: /s/<org>/<site>$`, and no sitemap line.
- Each indexable site's **extra robots.txt rules** are sanitized and then rewritten under the site's prefix: only `Allow` and `Disallow` lines that apply to all crawlers (before any `User-agent` line, or in a group that includes `User-agent: *`) are kept, and each path is prefixed with `/s/<org>/<site>`. `Disallow: /drafts-archive` becomes `Disallow: /s/acme/blog/drafts-archive`. `Crawl-delay`, `Sitemap`, comments and groups for specific crawlers are dropped.
- Each indexable site adds a `Sitemap:` line.
- At most 5,000 sites are included.

## Redirects

Manage redirects at **Website → SEO** (needs `seo.manage`): search, create, edit, activate or deactivate, delete, 25 per page, with a hit count per redirect.

- **From** is a site path such as `/old-post`. Paths are normalized (leading slash, duplicate slashes and trailing slash removed, query and fragment dropped). `..`, backslashes and schemes are refused.
- **To** is a site path or an absolute `http(s)://` URL.
- **Type:** 301 (default), 308, 302 or 307.
- A redirect that would create a loop is refused ("This redirect would create a loop"). A second redirect from the same path is refused ("A redirect from this path already exists").
- Publishing an entry at a new path creates a 301 automatically (see [Content](content.md#slugs-and-redirects)).

How redirects are served: a request to a path with no live entry looks up an active redirect for that path. The request segments are percent-decoded and then normalized with `normalizePath` from `@nexus-cms/seo`, the same function that normalizes stored sources, so a source with non-ASCII characters (stored percent-encoded) matches whether the browser sends the path encoded or not. The lookup ignores case (`/Old-Post` matches a source `/old-post` and the other way round); if two sources differ only in case, the one that matches the request exactly wins. Next.js server components can only send 307 and 308, so `app/s/[org]/[site]/[...path]/layout.tsx` maps the stored types:

| Stored type | HTTP status sent |
| ----------- | ---------------- |
| 301         | 308              |
| 308         | 308              |
| 302         | 307              |
| 307         | 307              |

Search engines treat 308 like 301 and 307 like 302. Site paths in the destination are prefixed with `/s/<org>/<site>`.

Any path without a live entry is checked against redirects, so deeper paths such as `/2020/01/old-post` work as sources. The HTTP API returns redirects as data instead of an HTTP redirect (see [API](api.md)).

## RSS feed

`/s/<org>/<site>/feed.xml` is RSS 2.0 with an `atom:link rel="self"`:

- The 20 latest published posts, newest first.
- Each item has title, link, `guid` (the URL), `pubDate`, and the summary or meta description as description.
- The channel has the site name, description, language (the site's default locale) and `lastBuildDate`.
- For hidden sites the feed is still served, with `X-Robots-Tag: noindex`.
