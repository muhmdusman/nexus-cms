# Example: static export

Exports every published entry of a site to plain HTML files using only the public delivery API
(`@nexus-cms/sdk`, no API key). Useful as a backup, for hosting a snapshot on any static host, or as a starting
point for your own static site generator.

```
cd examples/static-export
node src/export.ts --url http://localhost:3000 --org acme --site blog --out ./out
node src/export.ts --org acme --site blog --type post --type page   # only some content types; NEXUS_URL from the env
```

| option            | default      | meaning                                                                           |
| ----------------- | ------------ | --------------------------------------------------------------------------------- |
| `--url`           | `$NEXUS_URL` | Origin of the NEXUS CMS app                                                       |
| `--org`, `--site` | required     | Organization and site slugs (as in `/s/{org}/{site}`)                             |
| `--out`           | `out`        | Output directory (created; existing files are overwritten, others are left alone) |
| `--type`          | all types    | Content type key; repeat for several                                              |
| `--concurrency`   | `4`          | Parallel entry requests (1-16)                                                    |

Output:

- `out/index.html`: site name, description and every exported entry grouped by content type.
- `out/<path>/index.html` per entry (`/hello` becomes `out/hello/index.html`, `/docs/install` becomes
  `out/docs/install/index.html`), with the server-rendered body HTML, title (site title template), meta description,
  canonical URL (the entry's canonical URL or its live page) and `noindex` when the site or entry asks for it.

Links between exported pages are relative, so the export works from any directory or `file://`. Navigation links to
pages that were not exported point at the live site. Images, videos and files keep their CMS media URLs; the export
does not download media. The body HTML uses the CMS's Tailwind class names; the export ships only a small built-in
stylesheet.

Exit code 0 on success, 1 if any entry failed (the others are still written), 2 on missing arguments.

Typecheck: `../../node_modules/.bin/tsc -p .`
