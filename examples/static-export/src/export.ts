/**
 * Exports every published entry of a site to static HTML through the public delivery API (no API key needed).
 *
 *   node src/export.ts --org acme --site blog [--url http://localhost:3000] [--out ./out] [--type post ...] [--concurrency 4]
 *
 * Writes `<out>/index.html` (all entries grouped by type) and `<out>/<entry path>/index.html` per entry. Links between
 * exported pages are relative, so the output works from any directory or file://. Images and files keep pointing
 * at the CMS media URLs.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { createClient, isNexusApiError, isRedirect, type PublicEntryResponse, type PublicListEntry, type PublicSite, type SiteClient } from "@nexus-cms/sdk";

const { values: args } = parseArgs({
  options: {
    url: { type: "string" },
    org: { type: "string" },
    site: { type: "string" },
    out: { type: "string", default: "out" },
    type: { type: "string", multiple: true },
    concurrency: { type: "string", default: "4" },
  },
});

const baseUrl = args.url ?? process.env.NEXUS_URL;
if (!baseUrl || !args.org || !args.site) {
  console.error("Usage: node src/export.ts --org <org slug> --site <site slug> [--url <NEXUS_URL>] [--out out] [--type post ...] [--concurrency 4]");
  process.exit(2);
}
const concurrency = Math.min(Math.max(Number.parseInt(args.concurrency, 10) || 4, 1), 16);
const outDir = resolve(args.out);

const PATH_RE = /^(\/[a-z0-9]+(?:-[a-z0-9]+)*){1,2}$/;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Relative prefix from a page at `path` back to the export root ("" for the index). */
const rootFrom = (path: string): string => "../".repeat(path.split("/").filter(Boolean).length);
const pageHref = (root: string, path: string): string => `${root}${path.replace(/^\//, "")}${path === "/" ? "" : "/"}index.html`;

/** Navigation links: exported paths become relative links, other site paths go to the live site, external links stay. */
function navHref(href: string, root: string, exported: Set<string>, site: PublicSite): string {
  if (href === "/") return `${root}index.html`;
  if (href.startsWith("/") && !href.startsWith("//"))
    return exported.has(href.replace(/\/$/, "")) ? pageHref(root, href.replace(/\/$/, "")) : `${site.url}${href}`;
  return href;
}

function layout(
  site: PublicSite,
  page: { title: string; description: string; canonical: string; path: string; body: string; noindex: boolean },
  exported: Set<string>,
): string {
  const root = rootFrom(page.path);
  const nav = site.navigation.map((l) => `<a href="${esc(navHref(l.href, root, exported, site))}">${esc(l.label)}</a>`).join("\n        ");
  const footerLinks = site.footer.links.map((l) => `<a href="${esc(navHref(l.href, root, exported, site))}">${esc(l.label)}</a>`).join(" · ");
  return `<!doctype html>
<html lang="${esc(site.locale)}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(page.title)}</title>
    ${page.description ? `<meta name="description" content="${esc(page.description)}">` : ""}
    <link rel="canonical" href="${esc(page.canonical)}">
    ${page.noindex ? '<meta name="robots" content="noindex">' : ""}
    <style>
      body { font: 17px/1.6 system-ui, sans-serif; margin: 0; color: #1f2937; }
      header, main, footer { max-width: 46rem; margin: 0 auto; padding: 1rem 1.25rem; }
      header { display: flex; gap: 1rem; flex-wrap: wrap; align-items: baseline; border-bottom: 1px solid #e5e7eb; }
      header .brand { font-weight: 700; margin-right: auto; color: inherit; text-decoration: none; }
      footer { border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 0.9rem; }
      img, video { max-width: 100%; height: auto; }
      pre { overflow-x: auto; background: #f3f4f6; padding: 1rem; }
      @media (prefers-color-scheme: dark) { body { background: #111827; color: #e5e7eb; } pre { background: #1f2937; } header, footer { border-color: #374151; } a { color: #93c5fd; } }
    </style>
  </head>
  <body>
    <header>
      <a class="brand" href="${root}index.html">${esc(site.name)}</a>
        ${nav}
    </header>
    <main>
${page.body}
    </main>
    <footer>${site.footer.text ? `<p>${esc(site.footer.text)}</p>` : ""}${footerLinks ? `<p>${footerLinks}</p>` : ""}</footer>
  </body>
</html>
`;
}

function entryPage(site: PublicSite, r: PublicEntryResponse, exported: Set<string>): string {
  const e = r.entry;
  const pageTitle = e.seo.seoTitle ?? e.title;
  const title = site.seo.titleTemplate.includes("%s") ? site.seo.titleTemplate.replace("%s", pageTitle) : pageTitle;
  const date = new Date(e.publishedAt).toLocaleDateString(site.locale || "en", { dateStyle: "long" });
  const body = [
    `      <article>`,
    `        <h1>${esc(e.title)}</h1>`,
    `        <p><time datetime="${esc(e.publishedAt)}">${esc(date)}</time></p>`,
    e.summary && !e.html ? `        <p>${esc(e.summary)}</p>` : "",
    e.html ?? "",
    `      </article>`,
  ]
    .filter(Boolean)
    .join("\n");
  return layout(
    site,
    {
      title,
      description: e.seo.metaDescription ?? e.summary ?? site.seo.defaultDescription,
      canonical: e.seo.canonicalUrl ?? e.url,
      path: e.path,
      body,
      noindex: site.seo.noindex || !e.seo.robotsIndex,
    },
    exported,
  );
}

function indexPage(site: PublicSite, entries: PublicListEntry[], exported: Set<string>): string {
  const byType = new Map<string, PublicListEntry[]>();
  for (const e of entries) byType.set(e.typeKey, [...(byType.get(e.typeKey) ?? []), e]);
  const sections = [...byType]
    .map(([type, list]) => {
      const items = list
        .map(
          (e) =>
            `          <li><a href="${esc(pageHref("", e.path))}">${esc(e.title)}</a>${(e.summary ?? e.description) ? ` <span>${esc((e.summary ?? e.description)!)}</span>` : ""}</li>`,
        )
        .join("\n");
      return `      <section>\n        <h2>${esc(type)}</h2>\n        <ul>\n${items}\n        </ul>\n      </section>`;
    })
    .join("\n");
  const body = `      <h1>${esc(site.name)}</h1>\n${site.description ? `      <p>${esc(site.description)}</p>\n` : ""}${sections || "      <p>Nothing is published yet.</p>"}`;
  return layout(
    site,
    { title: site.name, description: site.description || site.seo.defaultDescription, canonical: site.url, path: "/", body, noindex: site.seo.noindex },
    exported,
  );
}

async function listAll(site: SiteClient, types: string[] | undefined): Promise<PublicListEntry[]> {
  const out: PublicListEntry[] = [];
  for (const type of types?.length ? types : [undefined]) {
    for (let offset = 0; ; offset += 100) {
      const page = await site.entries.list({ limit: 100, offset, ...(type ? { type } : {}) });
      out.push(...page.items);
      if (!page.pagination.hasMore || page.items.length === 0) break;
    }
  }
  return out;
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]!);
    }),
  );
}

/** Target file of an entry; refuses anything that could escape the output directory. */
function fileFor(path: string): string {
  if (!PATH_RE.test(path)) throw new Error(`unexpected entry path ${JSON.stringify(path)}`);
  const file = join(outDir, ...path.split("/").filter(Boolean), "index.html");
  if (!file.startsWith(outDir + sep)) throw new Error(`entry path escapes the output directory: ${path}`);
  return file;
}

async function write(file: string, html: string): Promise<void> {
  await mkdir(resolve(file, ".."), { recursive: true });
  await writeFile(file, html, "utf8");
}

async function main(): Promise<void> {
  const nexus = createClient({ baseUrl: baseUrl!, timeoutMs: 30_000 });
  const site = nexus.site(args.org!, args.site!);
  const info = await site.info();
  console.log(`Exporting ${info.name} (${info.url}) to ${outDir}`);

  const entries = await listAll(site, args.type);
  const exportable = entries.filter((e) => PATH_RE.test(e.path));
  for (const e of entries) if (!PATH_RE.test(e.path)) console.warn(`  skipping ${e.entryId}: unexpected path ${e.path}`);
  const exported = new Set(exportable.map((e) => e.path));

  let written = 0;
  const failed: string[] = [];
  await pool(exportable, concurrency, async (e) => {
    try {
      const r = await site.entries.get(e.path);
      if (isRedirect(r)) {
        console.warn(`  ${e.path} now redirects to ${r.redirect.destination}; skipped`);
        return;
      }
      await write(fileFor(e.path), entryPage(info, r, exported));
      written++;
      console.log(`  ${e.path}`);
    } catch (err) {
      failed.push(e.path);
      console.error(`  ${e.path} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  await write(
    join(outDir, "index.html"),
    indexPage(
      info,
      exportable.filter((e) => !failed.includes(e.path)),
      exported,
    ),
  );
  console.log(`Wrote ${written} entr${written === 1 ? "y" : "ies"} and index.html${failed.length ? `; ${failed.length} failed` : ""}.`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e: unknown) => {
  if (isNexusApiError(e)) console.error(`API error ${e.status} ${e.code}: ${e.message}`);
  else console.error(e);
  process.exitCode = 1;
});
