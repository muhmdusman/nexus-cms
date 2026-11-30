import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { PgDatabase } from "@nexus-cms/adapter-postgres";
import { JobWorker, MemoryJobQueue, SecretBox, verifyWebhookSignature, type Database } from "@nexus-cms/core";
import {
  archiveEntry,
  authenticateApiKey,
  cancelSchedule,
  createApiKey,
  createContentType,
  createEntry,
  createOrganization,
  createSite,
  createWebhook,
  createWebhookDeliveryHandler,
  deleteContentType,
  deleteEntry,
  deleteRedirect,
  deleteReusableBlock,
  deleteSite,
  duplicateEntry,
  emitEvent,
  getDashboardSummary,
  isPrivateAddress,
  getEntry,
  getPublicBlocks,
  getPublicSite,
  getPublishedSummaries,
  getSite,
  listActivity,
  listContentTypes,
  listDeliveries,
  listEntries,
  listPublicRobots,
  listPublished,
  listSiteMembers,
  setSiteRole,
  listRedirects,
  listRevisions,
  listSitemapEntries,
  publishEntry,
  requestChanges,
  requestReview,
  resolvePublicPath,
  restoreEntry,
  restoreRevision,
  revokeApiKey,
  runDueSchedules,
  saveEntry,
  saveRedirect,
  saveReusableBlock,
  schedulePublish,
  scheduleUnpublish,
  searchEntries,
  unpublishEntry,
  updateContentType,
  updateSite,
  validateFieldValues,
  WEBHOOK_JOB,
  type FieldDefinition,
} from "../src/index.ts";

describe("field validation (no database)", () => {
  const defs: FieldDefinition[] = [
    { key: "price", label: "Price", type: "number", min: 0, required: true },
    { key: "colour", label: "Colour", type: "select", options: ["red", "blue"] },
    { key: "site", label: "Site", type: "url" },
    { key: "launch", label: "Launch", type: "date" },
    { key: "flag", label: "Flag", type: "boolean" },
    { key: "photo", label: "Photo", type: "media" },
  ];
  it("accepts valid values, drops unknown keys and empty values", () => {
    const r = validateFieldValues(defs, {
      price: 10,
      colour: "red",
      site: "https://a.co",
      launch: "2027-01-02",
      flag: false,
      photo: "11111111-2222-4333-8444-555555555555",
      hacker: "x",
      colourless: "",
    });
    assert.ok(r.ok);
    assert.deepEqual(Object.keys(r.value).sort(), ["colour", "flag", "launch", "photo", "price", "site"]);
  });
  it("enforces required fields, types, options and safe URLs", () => {
    for (const bad of [
      {},
      { price: -1 },
      { price: "10" },
      { price: 1, colour: "green" },
      { price: 1, site: "javascript:alert(1)" },
      { price: 1, site: "//evil.example" },
      { price: 1, launch: "tomorrow" },
      { price: 1, photo: "../x" },
    ]) {
      assert.ok(!validateFieldValues(defs, bad).ok, JSON.stringify(bad));
    }
  });
});

describe("webhook destination checks (no database)", () => {
  it("refuses loopback, private, link-local, mapped and reserved addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "[::1]",
      "fd00::1",
      "fe80::1%eth0",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:172.16.0.1",
      "::ffff:169.254.169.254",
      "::ffff:a9fe:a9fe",
      "64:ff9b::10.0.0.1",
      "2002:7f00:1::1",
      "not-an-ip",
    ]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
  });
  it("allows public addresses", () => {
    for (const ip of ["93.184.216.34", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) assert.equal(isPrivateAddress(ip), false, ip);
  });
});

const url = process.env.DATABASE_URL;

if (!url) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("cms services (postgres)", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  describe("CMS services on PostgreSQL", () => {
    const pool = new pg.Pool({ connectionString: url, max: 8 });
    const db: Database = new PgDatabase({ pool });
    const suffix = randomUUID().slice(0, 8);
    const u = { admin: randomUUID(), editor: randomUUID(), author: randomUUID(), contributor: randomUUID(), outsider: randomUUID() };
    let orgId = "";
    let orgSlug = "";
    let siteId = "";
    let siteSlug = "";
    const doc = (text: string) => ({ version: 1, type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

    before(async () => {
      await db.asService(async (tx) => {
        for (const [k, id] of Object.entries(u))
          await tx.query(`insert into public.users (id, email, email_verified_at) values ($1, $2, now())`, [id, `${k}-${suffix}@example.com`]);
      });
      const org = await createOrganization(db, u.admin, { name: `CMS Org ${suffix}` });
      assert.ok(org.ok);
      orgId = org.value.id;
      orgSlug = org.value.slug;
      const site = await createSite(db, u.admin, { organizationId: orgId, name: "Magazine" });
      assert.ok(site.ok);
      siteId = site.value.id;
      siteSlug = site.value.slug;
      await db.asService(async (tx) => {
        for (const [k, role] of [
          ["editor", "EDITOR"],
          ["author", "AUTHOR"],
          ["contributor", "CONTRIBUTOR"],
        ] as const) {
          await tx.query(`insert into public.organization_members (organization_id, user_id, role_key) values ($1, $2, $3)`, [orgId, u[k], role]);
        }
      });
    });

    after(async () => {
      await db.asService(async (tx) => {
        await tx.query(`delete from public.organizations where id = $1`, [orgId]);
        await tx.query(`delete from public.users where id = any($1::uuid[])`, [Object.values(u)]);
      });
      await pool.end();
    });

    describe("content types", () => {
      it("new sites get built-in types with routing and reference fields", async () => {
        const r = await listContentTypes(db, u.admin, siteId);
        assert.ok(r.ok);
        const byKey = Object.fromEntries(r.value.map((t) => [t.key, t]));
        assert.deepEqual(Object.keys(byKey).sort(), ["author", "category", "landing_page", "page", "post", "tag"]);
        assert.equal(byKey.post!.urlPrefix, "");
        assert.equal(byKey.category!.urlPrefix, "category");
        assert.equal(byKey.tag!.hasBody, false);
        assert.deepEqual(
          byKey.post!.fields.map((f) => f.key),
          ["categories", "tags", "authors"],
        );
      });

      it("custom types: create, validate, update, and delete only when empty", async () => {
        const bad = await createContentType(db, u.admin, { siteId, key: "product", name: "Products", urlPrefix: "", fields: [] });
        assert.ok(!bad.ok, "custom types need a prefix");
        const reserved = await createContentType(db, u.admin, { siteId, key: "product", name: "Products", urlPrefix: "api" });
        assert.ok(!reserved.ok);
        const badField = await createContentType(db, u.admin, {
          siteId,
          key: "product",
          name: "Products",
          urlPrefix: "products",
          fields: [{ key: "title", label: "T", type: "text" }],
        });
        assert.ok(!badField.ok, "reserved field key");
        const badRef = await createContentType(db, u.admin, {
          siteId,
          key: "product",
          name: "Products",
          urlPrefix: "products",
          fields: [{ key: "maker", label: "Maker", type: "reference", to: "nope" }],
        });
        assert.ok(!badRef.ok, "reference target must exist");
        const denied = await createContentType(db, u.editor, { siteId, key: "product", name: "Products", urlPrefix: "products" });
        assert.ok(!denied.ok && denied.error.code === "forbidden", "editors cannot manage types");

        const created = await createContentType(db, u.admin, {
          siteId,
          key: "product",
          name: "Products",
          urlPrefix: "products",
          fields: [
            { key: "price", label: "Price", type: "number", min: 0, required: true },
            { key: "category", label: "Category", type: "reference", to: "category" },
          ],
        });
        assert.ok(created.ok, JSON.stringify(created));
        const dup = await createContentType(db, u.admin, { siteId, key: "gadget", name: "Gadgets", urlPrefix: "products" });
        assert.ok(!dup.ok && dup.error.code === "slug_taken", "prefixes are unique per site");

        const e = await createEntry(db, u.editor, { siteId, typeKey: "product", title: "Widget", fields: { price: 9.5 } });
        assert.ok(e.ok);
        assert.equal(e.value.path, "/products/widget");
        const missing = await createEntry(db, u.editor, { siteId, typeKey: "product", title: "No price" });
        assert.ok(!missing.ok, "required field");

        const blocked = await deleteContentType(db, u.admin, siteId, "product");
        assert.ok(!blocked.ok && /entries/.test(blocked.error.message));
        const renamed = await updateContentType(db, u.admin, {
          siteId,
          key: "product",
          name: "Shop items",
          urlPrefix: "shop",
          fields: [{ key: "price", label: "Price", type: "number", required: true }],
        });
        assert.ok(renamed.ok);
        const moved = await getEntry(db, u.editor, e.value.id);
        assert.ok(moved.ok && moved.value.path === "/shop/widget", "entries follow the new prefix");
        assert.ok(!(await deleteContentType(db, u.admin, siteId, "post")).ok, "built-ins cannot be deleted");
        const builtin = await updateContentType(db, u.admin, { siteId, key: "post", name: "Articles", urlPrefix: "articles", fields: [] });
        assert.ok(builtin.ok);
        const post = await listContentTypes(db, u.admin, siteId);
        assert.ok(post.ok && post.value.find((t) => t.key === "post")!.urlPrefix === "", "built-in prefixes do not change");
        await updateContentType(db, u.admin, {
          siteId,
          key: "post",
          name: "Posts",
          fields: [
            { key: "categories", label: "Categories", type: "reference", to: "category", multiple: true },
            { key: "tags", label: "Tags", type: "reference", to: "tag", multiple: true },
            { key: "authors", label: "Authors", type: "reference", to: "author", multiple: true },
          ],
        });
      });
    });

    describe("entries, relations and the public site", () => {
      it("posts and pages share the root namespace; categories live under /category", async () => {
        const post = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Hello", slug: "hello" });
        assert.ok(post.ok);
        const page = await createEntry(db, u.editor, { siteId, typeKey: "page", title: "Hello page", slug: "hello" });
        assert.ok(!page.ok && page.error.code === "slug_taken");
        const cat = await createEntry(db, u.editor, { siteId, typeKey: "category", title: "Hello", slug: "hello" });
        assert.ok(cat.ok && cat.value.path === "/category/hello");
      });

      it("relations: saved, validated by type and site, snapshotted at publish, and used by public listings", async () => {
        const cat = await createEntry(db, u.editor, { siteId, typeKey: "category", title: "Travel", fields: { description: "Trips" } });
        const tag = await createEntry(db, u.editor, { siteId, typeKey: "tag", title: "Europe" });
        const author = await createEntry(db, u.editor, { siteId, typeKey: "author", title: "Ada Lovelace", fields: { role: "Writer" } });
        const post = await createEntry(db, u.author, { siteId, typeKey: "post", title: "A trip to Lisbon", summary: "Sun and sea" });
        assert.ok(cat.ok && tag.ok && author.ok && post.ok);
        const wrongType = await saveEntry(db, u.author, { entryId: post.value.id, title: "A trip to Lisbon", relations: { categories: [tag.value.id] } });
        assert.ok(!wrongType.ok, "a tag is not a category");
        const unknownKey = await saveEntry(db, u.author, { entryId: post.value.id, title: "A trip to Lisbon", relations: { categories: [randomUUID()] } });
        assert.ok(!unknownKey.ok);
        const saved = await saveEntry(db, u.author, {
          entryId: post.value.id,
          title: "A trip to Lisbon",
          document: doc("Lisbon is lovely."),
          relations: { categories: [cat.value.id], tags: [tag.value.id], authors: [author.value.id] },
        });
        assert.ok(saved.ok, JSON.stringify(saved));
        const detail = await getEntry(db, u.author, post.value.id);
        assert.ok(detail.ok);
        assert.deepEqual(
          detail.value.relations.categories?.map((x) => x.title),
          ["Travel"],
        );
        assert.equal(detail.value.summary, "Sun and sea");

        for (const id of [cat.value.id, tag.value.id, author.value.id]) assert.ok((await publishEntry(db, u.editor, id)).ok);
        assert.ok((await publishEntry(db, u.author, post.value.id)).ok, "authors publish their own posts");

        const resolved = await resolvePublicPath(db, { orgSlug, siteSlug, segments: [post.value.slug] });
        assert.ok(resolved?.kind === "entry");
        assert.equal(resolved.entry.summary, "Sun and sea");
        assert.deepEqual(resolved.entry.relations.categories, [cat.value.id]);
        const names = await getPublishedSummaries(db, { orgSlug, siteSlug, ids: [cat.value.id, tag.value.id, author.value.id] });
        assert.equal(names.get(cat.value.id)?.path, "/category/travel");
        const inCategory = await listPublished(db, { orgSlug, siteSlug, type: "post", relation: "categories", target: cat.value.id });
        assert.deepEqual(
          inCategory.items.map((i) => i.title),
          ["A trip to Lisbon"],
        );
        const catPage = await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["category", "travel"] });
        assert.ok(catPage?.kind === "entry" && catPage.entry.typeKey === "category" && catPage.entry.document === null);
        assert.equal(await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["category", "nope"] }), null);
        assert.equal(await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["../etc"] }), null);
        const sm = await listSitemapEntries(db, { orgSlug, siteSlug });
        assert.ok(sm.some((x) => x.path === "/category/travel") && sm.some((x) => x.path === `/${post.value.slug}`));
      });

      it("contributors tag their own drafts but cannot edit others' relations", async () => {
        const tag = await createEntry(db, u.editor, { siteId, typeKey: "tag", title: "Food" });
        const mine = await createEntry(db, u.contributor, { siteId, typeKey: "post", title: "Contributor post" });
        const theirs = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Editor post" });
        assert.ok(tag.ok && mine.ok && theirs.ok);
        assert.ok((await saveEntry(db, u.contributor, { entryId: mine.value.id, title: "Contributor post", relations: { tags: [tag.value.id] } })).ok);
        const r = await saveEntry(db, u.contributor, { entryId: theirs.value.id, title: "Hijack", relations: { tags: [tag.value.id] } });
        assert.ok(!r.ok && r.error.code === "forbidden");
      });

      it("changing the slug of a published entry creates a redirect from the old address, without loops", async () => {
        const e = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Old name", slug: "old-name" });
        assert.ok(e.ok);
        await publishEntry(db, u.editor, e.value.id);
        await saveEntry(db, u.editor, { entryId: e.value.id, title: "New name", slug: "new-name" });
        assert.ok((await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["old-name"] }))?.kind === "entry", "old address serves until republished");
        await publishEntry(db, u.editor, e.value.id);
        const red = await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["old-name"] });
        assert.deepEqual(red, { kind: "redirect", destination: "/new-name", status: 301 });
        await saveEntry(db, u.editor, { entryId: e.value.id, title: "Old name again", slug: "old-name" });
        await publishEntry(db, u.editor, e.value.id);
        assert.ok(
          (await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["old-name"] }))?.kind === "entry",
          "returning to an old slug removes the redirect from it",
        );
        assert.deepEqual(await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["new-name"] }), {
          kind: "redirect",
          destination: "/old-name",
          status: 301,
        });
      });
    });

    describe("listing", () => {
      it("filters by type, status and text, sorts and paginates", async () => {
        for (let i = 0; i < 5; i++) await createEntry(db, u.editor, { siteId, typeKey: "page", title: `Listing page ${i}` });
        const pages = await listEntries(db, u.editor, { siteId, type: "page", q: "listing page", sort: "title", dir: "asc", pageSize: 2, page: 2 });
        assert.ok(pages.ok);
        assert.equal(pages.value.total, 5);
        assert.equal(pages.value.pageCount, 3);
        assert.deepEqual(
          pages.value.items.map((i) => i.title),
          ["Listing page 2", "Listing page 3"],
        );
        const injection = await listEntries(db, u.editor, { siteId, q: "%' or 1=1 --" });
        assert.ok(injection.ok && injection.value.total === 0);
        const outsider = await listEntries(db, u.outsider, { siteId });
        assert.ok(outsider.ok && outsider.value.total === 0);
        const found = await searchEntries(db, u.editor, { siteId, typeKey: "page", q: "page 4" });
        assert.deepEqual(
          found.map((f) => f.title),
          ["Listing page 4"],
        );
      });
    });

    describe("workflow", () => {
      it("review: contributor submits, only publishers request changes, editing clears changes-requested, publishing clears review", async () => {
        const e = await createEntry(db, u.contributor, { siteId, typeKey: "post", title: "Needs review" });
        assert.ok(e.ok);
        assert.ok((await requestReview(db, u.contributor, e.value.id, "Please check")).ok);
        const pending = await listEntries(db, u.editor, { siteId, status: "review" });
        assert.ok(pending.ok && pending.value.items.some((i) => i.id === e.value.id));
        const notAllowed = await requestChanges(db, u.contributor, e.value.id, "Fix it");
        assert.ok(!notAllowed.ok);
        assert.ok((await requestChanges(db, u.editor, e.value.id, "Add a conclusion")).ok);
        let d = await getEntry(db, u.contributor, e.value.id);
        assert.ok(d.ok && d.value.reviewStatus === "changes_requested" && d.value.reviewNote === "Add a conclusion");
        await saveEntry(db, u.contributor, { entryId: e.value.id, title: "Needs review", document: doc("With a conclusion.") });
        d = await getEntry(db, u.contributor, e.value.id);
        assert.ok(d.ok && d.value.reviewStatus === "none");
        await requestReview(db, u.contributor, e.value.id);
        assert.ok(!(await publishEntry(db, u.contributor, e.value.id)).ok, "contributors cannot publish");
        assert.ok((await publishEntry(db, u.editor, e.value.id)).ok);
        d = await getEntry(db, u.editor, e.value.id);
        assert.ok(d.ok && d.value.reviewStatus === "none" && d.value.status === "published");
      });

      it("scheduling: publish later, permission re-checked at run time, unpublish later, cancel", async () => {
        const e = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Scheduled post" });
        assert.ok(e.ok);
        const now = new Date();
        assert.ok(!(await schedulePublish(db, u.editor, e.value.id, new Date(now.getTime() + 1000), now)).ok, "too soon");
        assert.ok(!(await schedulePublish(db, u.contributor, e.value.id, new Date(now.getTime() + 3600_000), now)).ok, "contributors cannot schedule");
        const at = new Date(now.getTime() + 3600_000);
        assert.ok((await schedulePublish(db, u.editor, e.value.id, at, now)).ok);
        let d = await getEntry(db, u.editor, e.value.id);
        assert.ok(d.ok && d.value.status === "scheduled" && d.value.scheduledFor === at.toISOString());
        assert.equal((await runDueSchedules(db, { now })).filter((r) => r.entryId === e.value.id).length, 0, "not due yet");
        const ran = await runDueSchedules(db, { now: new Date(at.getTime() + 1000) });
        assert.deepEqual(
          ran.filter((r) => r.entryId === e.value.id).map((r) => r.outcome),
          ["done"],
        );
        d = await getEntry(db, u.editor, e.value.id);
        assert.ok(d.ok && d.value.status === "published" && d.value.scheduledFor === null);

        const off = new Date(Date.now() + 7200_000);
        assert.ok((await scheduleUnpublish(db, u.editor, e.value.id, off)).ok);
        d = await getEntry(db, u.editor, e.value.id);
        assert.ok(d.ok && d.value.unpublishAt === off.toISOString());
        await runDueSchedules(db, { now: new Date(off.getTime() + 1000) });
        d = await getEntry(db, u.editor, e.value.id);
        assert.ok(d.ok && d.value.status === "draft");

        const later = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Cancelled" });
        assert.ok(later.ok);
        await schedulePublish(db, u.editor, later.value.id, new Date(Date.now() + 3600_000));
        assert.ok((await cancelSchedule(db, u.editor, later.value.id, "publish")).ok);
        d = await getEntry(db, u.editor, later.value.id);
        assert.ok(d.ok && d.value.status === "draft");

        // The scheduler is demoted before the schedule runs: it fails instead of publishing.
        const risky = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Demoted scheduler" });
        assert.ok(risky.ok);
        const when = new Date(Date.now() + 3600_000);
        await schedulePublish(db, u.editor, risky.value.id, when);
        await db.asService((tx) =>
          tx.query(`update public.organization_members set role_key = 'CONTRIBUTOR' where organization_id = $1 and user_id = $2`, [orgId, u.editor]),
        );
        const result = await runDueSchedules(db, { now: new Date(when.getTime() + 1000) });
        assert.equal(result.find((r) => r.entryId === risky.value.id)?.outcome, "failed");
        await db.asService((tx) =>
          tx.query(`update public.organization_members set role_key = 'EDITOR' where organization_id = $1 and user_id = $2`, [orgId, u.editor]),
        );
        d = await getEntry(db, u.editor, risky.value.id);
        assert.ok(d.ok && d.value.status === "draft");
      });

      it("a published entry scheduled for new changes keeps serving the current version", async () => {
        const e = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Live", document: doc("v1") });
        assert.ok(e.ok);
        await publishEntry(db, u.editor, e.value.id);
        await saveEntry(db, u.editor, { entryId: e.value.id, title: "Live", document: doc("v2") });
        await schedulePublish(db, u.editor, e.value.id, new Date(Date.now() + 3600_000));
        const live = await resolvePublicPath(db, { orgSlug, siteSlug, segments: [e.value.slug] });
        assert.ok(live?.kind === "entry" && JSON.stringify(live.entry.document).includes("v1"));
      });

      it("archive, restore, duplicate and permanent delete", async () => {
        const e = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Archive me", document: doc("body") });
        assert.ok(e.ok);
        await publishEntry(db, u.editor, e.value.id);
        assert.ok(!(await archiveEntry(db, u.contributor, e.value.id)).ok);
        assert.ok((await archiveEntry(db, u.editor, e.value.id)).ok);
        assert.equal(await resolvePublicPath(db, { orgSlug, siteSlug, segments: [e.value.slug] }), null, "archived entries are offline");
        assert.ok(!(await publishEntry(db, u.editor, e.value.id)).ok, "archived entries cannot be published");
        const active = await listEntries(db, u.editor, { siteId });
        assert.ok(active.ok && !active.value.items.some((i) => i.id === e.value.id));
        assert.ok((await restoreEntry(db, u.editor, e.value.id)).ok);
        const copy = await duplicateEntry(db, u.editor, e.value.id);
        assert.ok(copy.ok);
        const c = await getEntry(db, u.editor, copy.value.id);
        assert.ok(c.ok && c.value.title === "Archive me (copy)" && c.value.status === "draft" && JSON.stringify(c.value.document).includes("body"));
        assert.ok(!(await deleteEntry(db, u.editor, e.value.id)).ok, "delete requires archive first");
        await archiveEntry(db, u.editor, e.value.id);
        assert.ok(!(await deleteEntry(db, u.author, e.value.id)).ok, "authors cannot delete");
        assert.ok((await deleteEntry(db, u.editor, e.value.id)).ok);
        assert.ok(!(await getEntry(db, u.editor, e.value.id)).ok);
      });

      it("revisions and versions: list, view, restore", async () => {
        const e = await createEntry(db, u.editor, { siteId, typeKey: "post", title: "Revisions", document: doc("first") });
        assert.ok(e.ok);
        await publishEntry(db, u.editor, e.value.id);
        await saveEntry(db, u.editor, { entryId: e.value.id, title: "Revisions v2", document: doc("second") });
        await publishEntry(db, u.editor, e.value.id);
        const list = await listRevisions(db, u.editor, e.value.id);
        assert.ok(list.ok);
        assert.equal(list.value.versions.length, 2);
        const firstRev = list.value.revisions.find((r) => r.title === "Revisions");
        assert.ok(firstRev);
        assert.ok((await restoreRevision(db, u.editor, e.value.id, firstRev.id)).ok);
        const d = await getEntry(db, u.editor, e.value.id);
        assert.ok(d.ok && d.value.title === "Revisions" && JSON.stringify(d.value.document).includes("first"));
        assert.ok(!(await listRevisions(db, u.outsider, e.value.id)).ok);
        assert.ok(!(await restoreRevision(db, u.contributor, e.value.id, firstRev.id)).ok);
      });

      it("unpublish requires publish rights", async () => {
        const e = await createEntry(db, u.editor, { siteId, typeKey: "page", title: "Stay online" });
        assert.ok(e.ok);
        await publishEntry(db, u.editor, e.value.id);
        assert.ok(!(await unpublishEntry(db, u.contributor, e.value.id)).ok);
      });
    });

    describe("sites, settings, redirects, reusable blocks", () => {
      it("settings: validated, sanitized, public site info reflects them", async () => {
        const bad = await updateSite(db, u.admin, { siteId, settings: { navigation: [{ label: "x", href: "javascript:alert(1)" }] } });
        assert.ok(!bad.ok);
        const badTheme = await updateSite(db, u.admin, { siteId, settings: { themeOverrides: { primary: "red;}body{background:url(x)" } } });
        assert.ok(!badTheme.ok);
        const denied = await updateSite(db, u.editor, { siteId, settings: {} });
        assert.ok(!denied.ok && denied.error.code === "forbidden");
        const r = await updateSite(db, u.admin, {
          siteId,
          name: "The Magazine",
          settings: {
            description: "Stories",
            themeKey: "editorial",
            themeOverrides: { primary: "#336699" },
            navigation: [{ label: "About", href: "/about" }],
            seo: { titleTemplate: "%s - Mag", robotsExtra: "Disallow: /private\n<script>alert(1)</script>", noindexSite: false },
          },
        });
        assert.ok(r.ok, JSON.stringify(r));
        assert.equal(r.value.settings.seo.robotsExtra, "Disallow: /private");
        const pub = await getPublicSite(db, { orgSlug, siteSlug });
        assert.equal(pub?.name, "The Magazine");
        assert.equal(pub?.settings.themeKey, "editorial");
        assert.deepEqual(pub?.settings.navigation, [{ label: "About", href: "/about" }]);
        const s = await getSite(db, u.editor, siteId);
        assert.ok(s.ok && !s.value.canManage);
      });

      it("redirects: validated, loop-safe, resolved publicly, managed by SEO managers only", async () => {
        assert.ok(!(await saveRedirect(db, u.admin, { siteId, source: "javascript:x", destination: "/a", type: 301 })).ok);
        assert.ok(!(await saveRedirect(db, u.author, { siteId, source: "/promo", destination: "/a", type: 302 })).ok, "authors lack seo.manage");
        const a = await saveRedirect(db, u.editor, { siteId, source: "/promo", destination: "/summer-sale", type: 302 });
        assert.ok(a.ok);
        assert.ok(!(await saveRedirect(db, u.editor, { siteId, source: "/summer-sale", destination: "/promo", type: 301 })).ok, "loop");
        assert.ok(!(await saveRedirect(db, u.editor, { siteId, source: "/promo", destination: "/x", type: 301 })).ok, "duplicate source");
        const ext = await saveRedirect(db, u.editor, { siteId, source: "/docs", destination: "https://docs.example.com/", type: 308 });
        assert.ok(ext.ok);
        assert.deepEqual(await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["promo"] }), {
          kind: "redirect",
          destination: "/summer-sale",
          status: 302,
        });
        const list = await listRedirects(db, u.editor, { siteId, q: "promo" });
        assert.ok(list.ok && list.value.items[0]?.hitCount === 1);
        assert.ok((await deleteRedirect(db, u.editor, { siteId, id: a.value.id })).ok);
        assert.equal(await resolvePublicPath(db, { orgSlug, siteSlug, segments: ["promo"] }), null);
      });

      it("reusable blocks: saved, public through published sites, protected while in use", async () => {
        const b = await saveReusableBlock(db, u.editor, { siteId, name: "Newsletter CTA", blockType: "cta", data: { heading: "Subscribe" } });
        assert.ok(b.ok);
        assert.ok(!(await saveReusableBlock(db, u.editor, { siteId, name: "Bad", blockType: "cta", data: { __proto__: { x: 1 }, constructor: 1 } })).ok);
        assert.ok(!(await saveReusableBlock(db, u.contributor, { siteId, name: "Nope", blockType: "cta", data: {} })).ok);
        const e = await createEntry(db, u.editor, {
          siteId,
          typeKey: "page",
          title: "With block",
          document: { version: 1, type: "doc", content: [{ type: "reusableBlock", attrs: { blockId: b.value.id } }] },
        });
        assert.ok(e.ok, JSON.stringify(e));
        assert.ok(!(await deleteReusableBlock(db, u.editor, { siteId, id: b.value.id })).ok, "in use");
        const pub = await getPublicBlocks(db, { orgSlug, siteSlug, ids: [b.value.id] });
        assert.equal(pub.get(b.value.id)?.blockType, "cta");
      });

      it("reusable block media becomes public when an embedding entry is published, and is protected while live", async () => {
        const newAsset = (name: string) =>
          db.asService(
            async (tx) =>
              (
                await tx.query<{ id: string }>(
                  `insert into public.media_assets (site_id, organization_id, kind, status, filename) values ($1, $2, 'image', 'READY', $3) returning id`,
                  [siteId, orgId, name],
                )
              ).rows[0]!.id,
          );
        const isPublic = (id: string) =>
          db.asService(async (tx) => (await tx.query<{ p: boolean }>(`select is_public as p from public.media_assets where id = $1`, [id])).rows[0]!.p);
        const first = await newAsset("block-one.png");
        const second = await newAsset("block-two.png");
        const b = await saveReusableBlock(db, u.editor, { siteId, name: "Hero with image", blockType: "hero", data: { heading: "Hi", image: first } });
        assert.ok(b.ok, JSON.stringify(b));
        const e = await createEntry(db, u.editor, {
          siteId,
          typeKey: "page",
          title: "Embeds hero",
          document: { version: 1, type: "doc", content: [{ type: "reusableBlock", attrs: { blockId: b.value.id } }] },
        });
        assert.ok(e.ok);
        assert.equal(await isPublic(first), false);
        assert.ok((await publishEntry(db, u.editor, e.value.id)).ok);
        assert.equal(await isPublic(first), true, "publishing makes the block's media deliverable");
        const inUse = await db.asUser(
          u.editor,
          async (tx) => (await tx.query<{ u: boolean }>(`select public.media_in_published_use($1) as u`, [first])).rows[0]!.u,
        );
        assert.equal(inUse, true);
        assert.ok(
          (
            await saveReusableBlock(db, u.editor, {
              siteId,
              id: b.value.id,
              name: "Hero with image",
              blockType: "hero",
              data: { heading: "Hi", image: second },
            })
          ).ok,
        );
        assert.equal(await isPublic(second), true, "editing a live block publishes its new media");
      });
    });

    describe("site roles and robots", () => {
      it("org admins grant site roles; others cannot; grants add permissions on that site", async () => {
        const denied = await setSiteRole(db, u.editor, { siteId, memberId: u.contributor, role: "EDITOR" });
        assert.ok(!denied.ok);
        const before = await saveRedirect(db, u.contributor, { siteId, source: "/c-before", destination: "/x", type: 301 });
        assert.ok(!before.ok, "contributors lack seo.manage");
        const g = await setSiteRole(db, u.admin, { siteId, memberId: u.contributor, role: "EDITOR" });
        assert.ok(g.ok, JSON.stringify(g));
        const list = await listSiteMembers(db, u.admin, siteId);
        assert.ok(list.ok && list.value.canManage);
        assert.equal(list.value.members.find((m) => m.userId === u.contributor)?.siteRole, "EDITOR");
        const after = await saveRedirect(db, u.contributor, { siteId, source: "/c-after", destination: "/x", type: 301 });
        assert.ok(after.ok, "site EDITOR role grants seo.manage on this site");
        assert.ok(!(await setSiteRole(db, u.admin, { siteId, memberId: u.outsider, role: "EDITOR" })).ok, "outsiders cannot get site roles");
        assert.ok(!(await setSiteRole(db, u.admin, { siteId, memberId: u.contributor, role: "SUPER_ADMIN" })).ok);
        const r = await setSiteRole(db, u.admin, { siteId, memberId: u.contributor, role: null });
        assert.ok(r.ok);
        const outsiderView = await listSiteMembers(db, u.outsider, siteId);
        assert.ok(!outsiderView.ok);
      });

      it("robots settings are listed for every site", async () => {
        const all = await listPublicRobots(db);
        const mine = all.find((x) => x.orgSlug === orgSlug && x.siteSlug === siteSlug);
        assert.ok(mine);
        assert.equal(typeof mine.noindex, "boolean");
      });
    });

    describe("API keys", () => {
      it("create (shown once), authenticate, scopes, revoke; only org admins manage them", async () => {
        assert.ok(!(await createApiKey(db, u.editor, { siteId, name: "ci", scopes: ["content:read"] })).ok);
        assert.ok(!(await createApiKey(db, u.admin, { siteId, name: "ci", scopes: ["root"] })).ok);
        const k = await createApiKey(db, u.admin, { siteId, name: "ci", scopes: ["content:read", "content:write"] });
        assert.ok(k.ok);
        assert.match(k.value.token, /^nxk_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/);
        const p = await authenticateApiKey(db, k.value.token);
        assert.deepEqual(p && { siteId: p.siteId, userId: p.userId, scopes: p.scopes }, { siteId, userId: u.admin, scopes: ["content:read", "content:write"] });
        assert.equal(await authenticateApiKey(db, k.value.token.slice(0, -1) + "x"), null);
        assert.equal(await authenticateApiKey(db, "Bearer nonsense"), null);
        const stored = await db.asService((tx) => tx.query<{ key_hash: Buffer }>(`select key_hash from public.api_keys where id = $1`, [k.value.id]));
        assert.ok(!stored.rows[0]!.key_hash.toString("utf8").includes(k.value.token), "only the hash is stored");
        assert.ok((await revokeApiKey(db, u.admin, { siteId, id: k.value.id })).ok);
        assert.equal(await authenticateApiKey(db, k.value.token), null);
      });
    });

    describe("webhooks", () => {
      let server: Server;
      let port = 0;
      const received: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];
      let failNext = 0;
      before(async () => {
        server = createServer((req, res) => {
          let body = "";
          req.on("data", (c) => (body += c));
          req.on("end", () => {
            received.push({ headers: req.headers, body });
            if (failNext > 0) {
              failNext--;
              res.writeHead(500).end();
            } else res.writeHead(204).end();
          });
        });
        await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
        port = (server.address() as { port: number }).port;
      });
      after(() => new Promise<void>((r) => server.close(() => r())));

      it("signed deliveries with retries; secrets encrypted; private targets refused in production mode", async () => {
        const secrets = new SecretBox("cd".repeat(32));
        const policy = { allowInsecure: true };
        assert.ok(
          !(
            await createWebhook({ db, secrets, policy: { allowInsecure: false } }, u.admin, {
              siteId,
              name: "x",
              url: `http://127.0.0.1:${port}/hook`,
              events: ["entry.published"],
            })
          ).ok,
          "https required in production",
        );
        assert.ok(
          !(await createWebhook({ db, secrets, policy }, u.editor, { siteId, name: "x", url: `http://127.0.0.1:${port}/hook`, events: ["entry.published"] }))
            .ok,
          "editors lack webhooks.manage",
        );
        const w = await createWebhook({ db, secrets, policy }, u.admin, {
          siteId,
          name: "Rebuild",
          url: `http://127.0.0.1:${port}/hook`,
          events: ["entry.published"],
        });
        assert.ok(w.ok);
        const stored = await db.asService((tx) =>
          tx.query<{ secret_ciphertext: string }>(`select secret_ciphertext from public.webhooks where id = $1`, [w.value.id]),
        );
        assert.ok(!stored.rows[0]!.secret_ciphertext.includes(w.value.secret));

        const queue = new MemoryJobQueue();
        assert.equal(await emitEvent({ db, queue }, { siteId, event: "entry.published", data: { entryId: "x", path: "/a" } }), 1);
        assert.equal(await emitEvent({ db, queue }, { siteId, event: "media.ready", data: {} }), 0, "not subscribed");
        failNext = 1;
        const worker = new JobWorker({ queue, handlers: { [WEBHOOK_JOB]: createWebhookDeliveryHandler({ db, secrets, policy }) }, backoffMs: () => 0 });
        await worker.runOnce();
        await worker.runOnce();
        assert.equal(received.length, 2, "retried after a 500");
        const last = received[1]!;
        assert.ok(verifyWebhookSignature(w.value.secret, String(last.headers["x-nexus-signature"]), last.body));
        assert.equal(JSON.parse(last.body).data.path, "/a");
        const deliveries = await listDeliveries(db, u.admin, { siteId, webhookId: w.value.id });
        assert.ok(deliveries.ok && deliveries.value[0]?.status === "succeeded" && deliveries.value[0].attempts === 2);

        const strict = createWebhookDeliveryHandler({ db, secrets, policy: { allowInsecure: false } });
        await emitEvent({ db, queue }, { siteId, event: "entry.published", data: {} });
        const [job] = await queue.claim(1, 1000);
        await assert.rejects(strict(job!), /not https|private/);
        assert.equal(received.length, 2, "nothing sent to the private address");
      });
    });

    describe("activity and overview", () => {
      it("audit log is readable by admins only and records actions with actors", async () => {
        const a = await listActivity(db, u.admin, { organizationId: orgId, siteId });
        assert.ok(a.ok && a.value.canRead);
        assert.ok(a.value.items.some((i) => i.action === "content.publish"));
        assert.ok(a.value.items.some((i) => i.action === "site.settings_update" && i.actor));
        const e = await listActivity(db, u.editor, { organizationId: orgId });
        assert.ok(e.ok && !e.value.canRead && e.value.items.length === 0);
        await assert.rejects(
          db.asUser(u.outsider, (tx) => tx.query(`select public.record_audit($1, null, 'fake.action', 'x', 'y')`, [orgId])),
          /not a member/,
        );
      });

      it("dashboard summary counts only what the user can see", async () => {
        const s = await getDashboardSummary(db, u.admin);
        assert.ok(s.sites >= 1 && s.entries.published > 0);
        const o = await getDashboardSummary(db, u.outsider);
        assert.equal(o.sites, 0);
        assert.equal(o.entries.published, 0);
      });
    });

    describe("site deletion", () => {
      it("requires org admin and slug confirmation, returns storage keys, removes everything", async () => {
        const s = await createSite(db, u.admin, { organizationId: orgId, name: "Temporary" });
        assert.ok(s.ok);
        await createEntry(db, u.admin, { siteId: s.value.id, typeKey: "post", title: "Bye" });
        assert.ok(!(await deleteSite(db, u.editor, { siteId: s.value.id, confirmSlug: s.value.slug })).ok);
        assert.ok(!(await deleteSite(db, u.admin, { siteId: s.value.id, confirmSlug: "wrong" })).ok);
        const d = await deleteSite(db, u.admin, { siteId: s.value.id, confirmSlug: s.value.slug });
        assert.ok(d.ok, JSON.stringify(d));
        assert.ok(!(await getSite(db, u.admin, s.value.id)).ok);
      });
    });
  });
}
