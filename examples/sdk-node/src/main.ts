/**
 * Walks through the API with @nexus-cms/sdk: list content types, create a draft, update it, publish it, read it
 * through the public delivery API, then unpublish and delete it.
 *
 *   NEXUS_URL=http://localhost:3000 NEXUS_API_KEY=nxk_... node src/main.ts [--type post] [--keep]
 *
 * The key needs content:read, content:write and content:publish. With --keep the entry stays published.
 */
import { parseArgs } from "node:util";
import { createClient, isNexusApiError, isRedirect, type Entry } from "@nexus-cms/sdk";

const { values: args } = parseArgs({ options: { type: { type: "string", default: "post" }, keep: { type: "boolean", default: false } } });

const baseUrl = process.env.NEXUS_URL;
const apiKey = process.env.NEXUS_API_KEY;
if (!baseUrl || !apiKey) {
  console.error("Set NEXUS_URL (e.g. http://localhost:3000) and NEXUS_API_KEY (a site API key, nxk_...).");
  process.exit(2);
}

const nexus = createClient({ baseUrl, apiKey, timeoutMs: 15_000 });
const step = (msg: string) => console.log(`\n> ${msg}`);

async function main(): Promise<void> {
  step("Content types of the key's site");
  const types = await nexus.manage.types.list();
  for (const t of types) console.log(`  ${t.key.padEnd(16)} ${t.name.padEnd(20)} prefix=${t.urlPrefix ? `/${t.urlPrefix}` : "/"} entries=${t.entryCount}`);
  const type = types.find((t) => t.key === args.type);
  if (!type) throw new Error(`The site has no content type "${args.type}". Pass --type <key>.`);

  step(`Creating a draft ${type.name}`);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:.TZ]/g, "")
    .slice(0, 14);
  let entry: Entry = await nexus.manage.entries.create({ typeKey: type.key, title: `SDK example ${stamp}` });
  console.log(`  id=${entry.id} status=${entry.status} path=${entry.path}`);

  let published = false;
  try {
    step("Updating it");
    entry = await nexus.manage.entries.update(entry.id, {
      summary: "Created by examples/sdk-node with @nexus-cms/sdk.",
      ...(type.hasBody
        ? {
            document: {
              version: 1 as const,
              type: "doc" as const,
              content: [
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Hello from the SDK" }] },
                { type: "paragraph", content: [{ type: "text", text: `This entry was written at ${new Date().toUTCString()}.` }] },
              ],
            },
          }
        : {}),
      seo: { metaDescription: "An entry created by the NEXUS CMS SDK example." },
      baseUpdatedAt: entry.updatedAt,
    });
    console.log(`  updatedAt=${entry.updatedAt}`);

    step("Publishing it");
    const pub = await nexus.manage.entries.publish(entry.id);
    published = true;
    console.log(`  version=${pub.versionId} path=${pub.path} status=${pub.entry.status}`);

    step("Reading it through the public delivery API");
    const site = nexus.site(entry.orgSlug, entry.siteSlug);
    const info = await site.info();
    console.log(`  site: ${info.name} (${info.url})`);
    const result = await site.entries.get(pub.path);
    if (isRedirect(result)) throw new Error(`Expected the entry, got a redirect to ${result.redirect.destination}`);
    console.log(`  title: ${result.entry.title}`);
    console.log(`  url:   ${result.entry.url}`);
    console.log(`  html:  ${(result.entry.html ?? "").slice(0, 160)}${(result.entry.html ?? "").length > 160 ? "..." : ""}`);

    if (args.keep) {
      step("--keep: leaving the entry published");
      return;
    }
    step("Unpublishing it");
    entry = await nexus.manage.entries.unpublish(entry.id);
    published = false;
    console.log(`  status=${entry.status}`);
  } finally {
    if (!args.keep) {
      step("Deleting it");
      try {
        if (published) await nexus.manage.entries.unpublish(entry.id);
        await nexus.manage.entries.delete(entry.id);
        console.log("  deleted");
      } catch (e) {
        console.error(`  could not delete ${entry.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
}

main().catch((e: unknown) => {
  if (isNexusApiError(e)) {
    console.error(`\nAPI error ${e.status} ${e.code}: ${e.message}`);
    for (const d of e.details) console.error(`  - ${d}`);
  } else console.error(e);
  process.exitCode = 1;
});
