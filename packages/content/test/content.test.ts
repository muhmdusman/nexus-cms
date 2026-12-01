import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { PgDatabase } from "@nexus-cms/adapter-postgres";
import type { Database } from "@nexus-cms/core";
import {
  createArticle,
  createOrganization,
  createSite,
  findPublicVariant,
  getArticle,
  getPublishedArticle,
  listArticles,
  listMyOrganizations,
  listPublishedArticles,
  publishArticle,
  saveDraft,
  slugify,
  unpublishArticle,
} from "../src/index.ts";

const url = process.env.DATABASE_URL;

describe("slugify", () => {
  it("makes URL-safe slugs", () => {
    assert.equal(slugify("Hello, World!"), "hello-world");
    assert.equal(slugify("Crème brûlée & café"), "creme-brulee-and-cafe");
    assert.equal(slugify("  --Already--Slugged--  "), "already-slugged");
    assert.equal(slugify("日本語"), "");
    assert.equal(slugify("a".repeat(200)).length, 80);
  });
});

if (!url) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("content services (postgres)", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  describe("content services on PostgreSQL", () => {
    const pool = new pg.Pool({ connectionString: url, max: 6 });
    const db: Database = new PgDatabase({ pool });
    const ids = { owner: randomUUID(), contributor: randomUUID(), outsider: randomUUID() };
    const suffix = randomUUID().slice(0, 8);
    let orgId = "";
    let orgSlug = "";
    let siteId = "";
    let siteSlug = "";
    const doc = (...content: unknown[]) => ({ version: 1, type: "doc", content });
    const para = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });

    before(async () => {
      await db.asService(async (tx) => {
        for (const [name, id] of Object.entries(ids))
          await tx.query(`insert into public.users (id, email, email_verified_at) values ($1, $2, now())`, [id, `${name}-${suffix}@example.com`]);
      });
      const org = await createOrganization(db, ids.owner, { name: `Content Org ${suffix}` });
      assert.ok(org.ok);
      orgId = org.value.id;
      orgSlug = org.value.slug;
      const site = await createSite(db, ids.owner, { organizationId: orgId, name: "Main Site" });
      assert.ok(site.ok);
      siteId = site.value.id;
      siteSlug = site.value.slug;
      await db.asService((tx) =>
        tx.query(`insert into public.organization_members (organization_id, user_id, role_key) values ($1, $2, 'CONTRIBUTOR')`, [orgId, ids.contributor]),
      );
    });

    after(async () => {
      await db.asService(async (tx) => {
        await tx.query(`delete from public.organizations where id = $1`, [orgId]);
        await tx.query(`delete from public.users where id = any($1::uuid[])`, [Object.values(ids)]);
      });
      await pool.end();
    });

    const readyAsset = (filename = "pic.png") =>
      db.asService(async (tx) => {
        const a = await tx.query<{ id: string }>(
          `insert into public.media_assets (site_id, organization_id, kind, status, filename) values ($1, $2, 'image', 'READY', $3) returning id`,
          [siteId, orgId, filename],
        );
        return a.rows[0]!.id;
      });

    describe("organizations and sites", () => {
      it("lists only what the user belongs to; auto-generates unique slugs", async () => {
        const mine = await listMyOrganizations(db, ids.owner);
        assert.deepEqual(
          mine.map((o) => o.id),
          [orgId],
        );
        assert.equal(mine[0]!.sites[0]?.slug, siteSlug);
        assert.deepEqual(await listMyOrganizations(db, ids.outsider), []);

        const again = await createOrganization(db, ids.outsider, { name: `Content Org ${suffix}` });
        assert.ok(again.ok);
        assert.notEqual(again.value.slug, orgSlug, "second organization with the same name gets a different address");
        await db.asService((tx) => tx.query(`delete from public.organizations where id = $1`, [again.value.id]));
      });

      it("validates input and refuses creating sites in other organizations", async () => {
        const bad = await createOrganization(db, ids.owner, { name: "   " });
        assert.ok(!bad.ok && bad.error.code === "invalid_input");
        const badSlug = await createOrganization(db, ids.owner, { name: "X", slug: "Not Valid!" });
        assert.ok(!badSlug.ok && badSlug.error.code === "invalid_input");
        const denied = await createSite(db, ids.outsider, { organizationId: orgId, name: "Intruder" });
        assert.ok(!denied.ok && denied.error.code === "forbidden");
        const contributor = await createSite(db, ids.contributor, { organizationId: orgId, name: "Not allowed" });
        assert.ok(!contributor.ok && contributor.error.code === "forbidden");
      });
    });

    describe("articles", () => {
      it("creates articles with unique slugs and lists them for members only", async () => {
        const a = await createArticle(db, ids.owner, { siteId, title: "Hello World" });
        const b = await createArticle(db, ids.owner, { siteId, title: "Hello World" });
        assert.ok(a.ok && b.ok);
        assert.equal(a.value.slug, "hello-world");
        assert.equal(b.value.slug, "hello-world-2");
        const list = await listArticles(db, ids.owner, siteId);
        assert.ok(list.ok && list.value.length >= 2);
        const outsider = await listArticles(db, ids.outsider, siteId);
        assert.ok(outsider.ok && outsider.value.length === 0, "outsider sees nothing");
        const noAccess = await createArticle(db, ids.outsider, { siteId, title: "Nope" });
        assert.ok(!noAccess.ok && noAccess.error.code === "forbidden");
      });

      it("draft round trip: save, reload, SEO fields, revisions checkpoint, media usage", async () => {
        const created = await createArticle(db, ids.owner, { siteId, title: "Round trip" });
        assert.ok(created.ok);
        const asset = await readyAsset();
        const saved = await saveDraft(db, ids.owner, {
          entryId: created.value.id,
          title: "Round trip (edited)",
          document: doc(para("Body text"), { type: "image", attrs: { assetId: asset, alt: "Pic" } }),
          featuredMediaId: asset,
          seo: { seoTitle: "SEO title", metaDescription: "A description", canonicalUrl: "https://example.com/round-trip", robotsIndex: true },
        });
        assert.ok(saved.ok, JSON.stringify(saved));
        const got = await getArticle(db, ids.owner, created.value.id);
        assert.ok(got.ok);
        assert.equal(got.value.title, "Round trip (edited)");
        assert.equal(got.value.seo.seoTitle, "SEO title");
        assert.equal(got.value.seo.canonicalUrl, "https://example.com/round-trip");
        assert.equal(got.value.featuredMediaId, asset);
        assert.equal(got.value.document.content.length, 2);
        assert.equal(got.value.orgSlug, orgSlug);

        const usage = await db.asService((tx) =>
          tx.query<{ field_path: string }>(`select field_path from public.media_usage where entry_id = $1 order by field_path`, [created.value.id]),
        );
        assert.deepEqual(
          usage.rows.map((r) => r.field_path),
          ["body", "featured"],
        );

        // A second save within the checkpoint window does not add another revision.
        await saveDraft(db, ids.owner, { entryId: created.value.id, title: "Round trip (edited)", document: doc(para("Body text v2")), featuredMediaId: null });
        const revs = await db.asService((tx) => tx.query(`select 1 from public.content_revisions where entry_id = $1`, [created.value.id]));
        assert.equal(revs.rowCount, 1);
        const usage2 = await db.asService((tx) => tx.query(`select 1 from public.media_usage where entry_id = $1`, [created.value.id]));
        assert.equal(usage2.rowCount, 0, "media usage is cleared when the images are removed");
      });

      it("rejects documents with disallowed content and never stores them", async () => {
        const created = await createArticle(db, ids.owner, { siteId, title: "Hostile" });
        assert.ok(created.ok);
        const evil = [
          doc({ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }),
          doc({ type: "script", content: [] }),
          doc({ type: "image", attrs: { assetId: "http://evil.example/x.png" } }),
        ];
        for (const d of evil) {
          const r = await saveDraft(db, ids.owner, { entryId: created.value.id, title: "Hostile", document: d });
          assert.ok(!r.ok && r.error.code === "invalid_document");
        }
        const got = await getArticle(db, ids.owner, created.value.id);
        assert.ok(got.ok);
        assert.equal(got.value.document.content.length, 1, "still the empty starter document");
      });

      it("detects lost updates with baseUpdatedAt", async () => {
        const created = await createArticle(db, ids.owner, { siteId, title: "Conflict" });
        assert.ok(created.ok);
        const first = await saveDraft(db, ids.owner, { entryId: created.value.id, title: "Conflict", document: doc(para("one")) });
        assert.ok(first.ok);
        const okSave = await saveDraft(db, ids.owner, {
          entryId: created.value.id,
          title: "Conflict",
          document: doc(para("two")),
          baseUpdatedAt: first.value.updatedAt,
        });
        assert.ok(okSave.ok);
        const stale = await saveDraft(db, ids.owner, {
          entryId: created.value.id,
          title: "Conflict",
          document: doc(para("stale")),
          baseUpdatedAt: first.value.updatedAt,
        });
        assert.ok(!stale.ok && stale.error.code === "conflict");
        const got = await getArticle(db, ids.owner, created.value.id);
        assert.ok(got.ok);
        assert.match(JSON.stringify(got.value.document), /two/);
      });

      it("slug changes are validated and unique", async () => {
        const a = await createArticle(db, ids.owner, { siteId, title: "Slug A" });
        const b = await createArticle(db, ids.owner, { siteId, title: "Slug B" });
        assert.ok(a.ok && b.ok);
        const bad = await saveDraft(db, ids.owner, { entryId: a.value.id, title: "Slug A", slug: "Not Valid", document: doc(para("x")) });
        assert.ok(!bad.ok && bad.error.code === "invalid_input");
        const taken = await saveDraft(db, ids.owner, { entryId: a.value.id, title: "Slug A", slug: b.value.slug, document: doc(para("x")) });
        assert.ok(!taken.ok && taken.error.code === "slug_taken");
        const changed = await saveDraft(db, ids.owner, { entryId: a.value.id, title: "Slug A", slug: "custom-address", document: doc(para("x")) });
        assert.ok(changed.ok && changed.value.slug === "custom-address");
      });

      it("another tenant cannot read or edit an article, and cannot see that it exists", async () => {
        const created = await createArticle(db, ids.owner, { siteId, title: "Private" });
        assert.ok(created.ok);
        const read = await getArticle(db, ids.outsider, created.value.id);
        assert.ok(!read.ok && read.error.code === "not_found");
        const write = await saveDraft(db, ids.outsider, { entryId: created.value.id, title: "Hacked", document: doc(para("x")) });
        assert.ok(!write.ok && write.error.code === "not_found");
        const pub = await publishArticle(db, ids.outsider, created.value.id);
        assert.ok(!pub.ok && pub.error.code === "not_found");
      });

      it("a contributor can write their own drafts but cannot publish or edit others'", async () => {
        const mine = await createArticle(db, ids.contributor, { siteId, title: "Contributor draft" });
        assert.ok(mine.ok);
        const save = await saveDraft(db, ids.contributor, {
          entryId: mine.value.id,
          title: "Contributor draft",
          document: doc(para("hello")),
          seo: { seoTitle: "t" },
        });
        assert.ok(save.ok);
        const pub = await publishArticle(db, ids.contributor, mine.value.id);
        assert.ok(!pub.ok && pub.error.code === "forbidden");

        const others = await createArticle(db, ids.owner, { siteId, title: "Owner's article" });
        assert.ok(others.ok);
        const edit = await saveDraft(db, ids.contributor, { entryId: others.value.id, title: "Taken over", document: doc(para("x")) });
        assert.ok(!edit.ok && edit.error.code === "forbidden");
      });
    });

    describe("publishing", () => {
      it("publish freezes a snapshot; later draft edits stay private until republished", async () => {
        const created = await createArticle(db, ids.owner, { siteId, title: "Public Post" });
        assert.ok(created.ok);
        await saveDraft(db, ids.owner, {
          entryId: created.value.id,
          title: "Public Post",
          document: doc(para("Version one")),
          seo: { seoTitle: "Public SEO", metaDescription: "Public description" },
        });
        const slugInfo = { orgSlug, siteSlug, slug: created.value.slug };
        assert.equal(await getPublishedArticle(db, slugInfo), null, "drafts are not public");

        const pub = await publishArticle(db, ids.owner, created.value.id);
        assert.ok(pub.ok, JSON.stringify(pub));
        const live = await getPublishedArticle(db, slugInfo);
        assert.ok(live);
        assert.equal(live.title, "Public Post");
        assert.equal(live.seo.seo_title, "Public SEO");
        assert.equal(live.seo.meta_description, "Public description");
        assert.match(JSON.stringify(live.document), /Version one/);

        const afterPublish = await saveDraft(db, ids.owner, { entryId: created.value.id, title: "Renamed draft", document: doc(para("Version two")) });
        assert.ok(afterPublish.ok);
        const stillLive = await getPublishedArticle(db, slugInfo);
        assert.equal(stillLive?.title, "Public Post");
        assert.match(JSON.stringify(stillLive?.document), /Version one/);
        const detail = await getArticle(db, ids.owner, created.value.id);
        assert.ok(detail.ok && detail.value.hasUnpublishedChanges);

        assert.ok((await publishArticle(db, ids.owner, created.value.id)).ok);
        const updated = await getPublishedArticle(db, slugInfo);
        assert.equal(updated?.title, "Renamed draft");
        const detail2 = await getArticle(db, ids.owner, created.value.id);
        assert.ok(detail2.ok && !detail2.value.hasUnpublishedChanges);

        const listing = await listPublishedArticles(db, { orgSlug, siteSlug });
        assert.ok(listing?.items.some((i) => i.slug === created.value.slug));
        assert.equal(await getPublishedArticle(db, { ...slugInfo, orgSlug: "other-org" }), null);
      });

      it("unpublish takes the article offline immediately", async () => {
        const created = await createArticle(db, ids.owner, { siteId, title: "Short lived" });
        assert.ok(created.ok);
        assert.ok((await publishArticle(db, ids.owner, created.value.id)).ok);
        const info = { orgSlug, siteSlug, slug: created.value.slug };
        assert.ok(await getPublishedArticle(db, info));
        const off = await unpublishArticle(db, ids.owner, created.value.id);
        assert.ok(off.ok);
        assert.equal(await getPublishedArticle(db, info), null);
        const denied = await unpublishArticle(db, ids.outsider, created.value.id);
        assert.ok(!denied.ok);
      });

      it("publishing is blocked while an image is not READY, and succeeds once it is", async () => {
        const created = await createArticle(db, ids.owner, { siteId, title: "With image" });
        assert.ok(created.ok);
        const assetId = await db.asService(
          async (tx) =>
            (
              await tx.query<{ id: string }>(
                `insert into public.media_assets (site_id, organization_id, kind, status, filename) values ($1, $2, 'image', 'PROCESSING', 'later.png') returning id`,
                [siteId, orgId],
              )
            ).rows[0]!.id,
        );
        await saveDraft(db, ids.owner, {
          entryId: created.value.id,
          title: "With image",
          document: doc(para("text"), { type: "image", attrs: { assetId, alt: "later" } }),
          featuredMediaId: assetId,
        });
        const blocked = await publishArticle(db, ids.owner, created.value.id);
        assert.ok(!blocked.ok && blocked.error.code === "media_not_ready");
        assert.equal(await getPublishedArticle(db, { orgSlug, siteSlug, slug: created.value.slug }), null);

        await db.asService(async (tx) => {
          await tx.query(`update public.media_assets set status = 'READY' where id = $1`, [assetId]);
          await tx.query(
            `insert into public.media_variants (asset_id, site_id, organization_id, variant, format, width, height, size_bytes, storage_key) values ($1, $2, $3, 'medium', 'webp', 10, 10, 1, $4), ($1, $2, $3, 'original', 'png', 10, 10, 1, $5)`,
            [assetId, siteId, orgId, `processed/${orgId}/${siteId}/${assetId}/medium/image.webp`, `processed/${orgId}/${siteId}/${assetId}/original/later.png`],
          );
        });
        assert.equal(await findPublicVariant(db, `processed/${orgId}/${siteId}/${assetId}/medium/image.webp`), null, "not public before publishing");
        assert.ok((await publishArticle(db, ids.owner, created.value.id)).ok);
        const live = await getPublishedArticle(db, { orgSlug, siteSlug, slug: created.value.slug });
        assert.equal(live?.featuredMediaId, assetId);
        assert.ok(await findPublicVariant(db, `processed/${orgId}/${siteId}/${assetId}/medium/image.webp`), "variant is public after publishing");
        assert.equal(await findPublicVariant(db, `processed/${orgId}/${siteId}/${assetId}/original/later.png`), null, "originals never become public");
      });

      it("an article cannot reference another site's image", async () => {
        const other = await createSite(db, ids.owner, { organizationId: orgId, name: "Second Site" });
        assert.ok(other.ok);
        const foreign = await db.asService(
          async (tx) =>
            (
              await tx.query<{ id: string }>(
                `insert into public.media_assets (site_id, organization_id, kind, status, filename) values ($1, $2, 'image', 'READY', 'foreign.png') returning id`,
                [other.value.id, orgId],
              )
            ).rows[0]!.id,
        );
        const created = await createArticle(db, ids.owner, { siteId, title: "Borrowing" });
        assert.ok(created.ok);
        const r = await saveDraft(db, ids.owner, {
          entryId: created.value.id,
          title: "Borrowing",
          document: doc({ type: "image", attrs: { assetId: foreign } }),
        });
        assert.ok(!r.ok && r.error.code === "invalid_input");
      });
    });
  });
}
