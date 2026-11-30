---
name: seo-engine
description: Implement metadata, JSON-LD, sitemap, robots, redirects, and the SEO analyzer in @nexus-cms/seo.
---

# SEO engine

- `@nexus-cms/seo` must work without database or auth packages: pure functions in, objects out.
- Emit only structured data types in the supported list (Article, BlogPosting, Organization, Person, Product, BreadcrumbList, WebSite, WebPage, FAQPage) and validate before rendering. Omit a field rather than guess it.
- Canonical URLs are absolute, use the site's primary verified domain, and strip tracking parameters.
- Sitemaps: split at 50,000 URLs or 50 MB, with an index. Include only published, indexable entries.
- Analyzer returns findings with severity, message, and a concrete fix. No ranking promises.
- External integrations (Search Console, Analytics, Bing) are optional adapters, off by default.
