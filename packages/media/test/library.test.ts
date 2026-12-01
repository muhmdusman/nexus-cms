import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { LocalFsStorage, type Database } from "@nexus-cms/core";
import { PgDatabase } from "@nexus-cms/adapter-postgres";
import { cleanupOrphanedFiles, deleteMedia, getMediaDetail, listMedia, updateMedia } from "../src/index.ts";

const url = process.env.DATABASE_URL;

if (!url) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("media library (postgres)", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  describe("media library on PostgreSQL", () => {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    const db: Database = new PgDatabase({ pool });
    const u = { admin: randomUUID(), viewer: randomUUID(), outsider: randomUUID() };
    let orgId = "";
    let siteId = "";
    let dirs: string[] = [];
    let processed: LocalFsStorage;
    let quarantine: LocalFsStorage;

    /** Inserts a READY asset with one stored variant, as the pipeline would. */
    async function asset(filename: string, kind = "image"): Promise<{ id: string; key: string }> {
      const id = randomUUID();
      const key = `processed/${orgId}/${siteId}/${id}/small/image.webp`;
      await processed.put(key, new Uint8Array([1, 2, 3]), { contentType: "image/webp" });
      await db.asService(async (tx) => {
        await tx.query(
          `insert into public.media_assets (id, site_id, organization_id, kind, status, filename, size_bytes) values ($1, $2, $3, $4::public.media_kind, 'READY', $5, 3)`,
          [id, siteId, orgId, kind, filename],
        );
        await tx.query(
          `insert into public.media_variants (asset_id, site_id, organization_id, variant, format, size_bytes, storage_key) values ($1, $2, $3, 'small', 'webp', 3, $4)`,
          [id, siteId, orgId, key],
        );
      });
      return { id, key };
    }

    before(async () => {
      dirs = [await mkdtemp(join(tmpdir(), "nexus-lp-")), await mkdtemp(join(tmpdir(), "nexus-lq-"))];
      processed = new LocalFsStorage({ rootDir: dirs[0]!, publicBaseUrl: "http://x", signingSecret: "l".repeat(40) });
      quarantine = new LocalFsStorage({ rootDir: dirs[1]!, publicBaseUrl: "http://x", signingSecret: "l".repeat(40) });
      await db.asService(async (tx) => {
        for (const [k, id] of Object.entries(u))
          await tx.query(`insert into public.users (id, email) values ($1, $2)`, [id, `${k}-${id.slice(0, 6)}@example.com`]);
      });
      orgId = await db.asUser(
        u.admin,
        async (tx) => (await tx.query<{ id: string }>(`select public.create_organization('Lib Org', $1) as id`, [`lib-${u.admin.slice(0, 8)}`])).rows[0]!.id,
      );
      siteId = await db.asUser(
        u.admin,
        async (tx) => (await tx.query<{ id: string }>(`select public.create_site($1, 'Lib', 'lib') as id`, [orgId])).rows[0]!.id,
      );
      await db.asService((tx) =>
        tx.query(`insert into public.organization_members (organization_id, user_id, role_key) values ($1, $2, 'VIEWER')`, [orgId, u.viewer]),
      );
    });
    after(async () => {
      await db.asService(async (tx) => {
        await tx.query(`delete from public.organizations where id = $1`, [orgId]);
        await tx.query(`delete from public.users where id = any($1::uuid[])`, [Object.values(u)]);
      });
      await pool.end();
      await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
    });

    it("lists with search, kind filter and pagination; outsiders see nothing", async () => {
      await asset("beach.png");
      await asset("mountain.png");
      await asset("manual.pdf", "document");
      const all = await listMedia(db, u.admin, { siteId, pageSize: 2 });
      assert.ok(all.ok && all.value.total === 3 && all.value.pageCount === 2 && all.value.items.length === 2);
      const docs = await listMedia(db, u.admin, { siteId, kind: "document" });
      assert.ok(docs.ok && docs.value.items.map((i) => i.filename).join() === "manual.pdf");
      const q = await listMedia(db, u.admin, { siteId, q: "mount" });
      assert.ok(q.ok && q.value.total === 1);
      const out = await listMedia(db, u.outsider, { siteId });
      assert.ok(out.ok && out.value.total === 0);
    });

    it("details include variants and usage; title and alt text are editable by managers only", async () => {
      const a = await asset("edit-me.png");
      const d = await getMediaDetail(db, u.admin, a.id);
      assert.ok(d.ok && d.value.variants.length === 1 && d.value.canManage);
      assert.ok((await updateMedia(db, u.admin, { assetId: a.id, title: "Edited", altText: "A description" })).ok);
      const d2 = await getMediaDetail(db, u.viewer, a.id);
      assert.ok(d2.ok && d2.value.title === "Edited" && d2.value.altText === "A description" && !d2.value.canManage);
      assert.ok(!(await updateMedia(db, u.viewer, { assetId: a.id, title: "Nope" })).ok);
      assert.ok(!(await getMediaDetail(db, u.outsider, a.id)).ok);
      await assert.rejects(
        db.asUser(u.admin, (tx) => tx.query(`update public.media_assets set status = 'PROCESSING' where id = $1`, [a.id])),
        /permission denied/,
      );
    });

    it("deletion removes rows and files; refused while used by published content; refused for viewers", async () => {
      const free = await asset("unused.png");
      assert.ok(!(await deleteMedia({ db, processed, quarantine }, u.viewer, free.id)).ok);
      const r = await deleteMedia({ db, processed, quarantine }, u.admin, free.id);
      assert.ok(r.ok && r.value.files === 1);
      assert.equal(await processed.head(free.key), null);
      assert.ok(!(await getMediaDetail(db, u.admin, free.id)).ok);

      const used = await asset("used.png");
      await db.asUser(u.admin, async (tx) => {
        const t = await tx.query<{ id: string }>(`select id from public.content_types where site_id = $1 and key = 'post'`, [siteId]);
        const e = await tx.query<{ id: string }>(
          `insert into public.content_entries (site_id, organization_id, content_type_id, slug, title, created_by, featured_media_id) values ($1, $2, $3, 'with-image', 'With image', $4, $5) returning id`,
          [siteId, orgId, t.rows[0]!.id, u.admin, used.id],
        );
        await tx.query(`select public.publish_entry($1)`, [e.rows[0]!.id]);
      });
      const blocked = await deleteMedia({ db, processed, quarantine }, u.admin, used.id);
      assert.ok(!blocked.ok && blocked.error.code === "in_use");
      assert.ok(await processed.head(used.key), "files stay");
    });

    it("orphan cleanup removes only unreferenced old files", async () => {
      const kept = await asset("kept.png");
      await processed.put(`processed/${orgId}/${siteId}/orphan/small/image.webp`, new Uint8Array([9]));
      const removed = await cleanupOrphanedFiles({ db, processed }, { olderThanMs: 0, now: new Date(Date.now() + 1000) });
      assert.ok(removed >= 1);
      assert.equal(await processed.head(`processed/${orgId}/${siteId}/orphan/small/image.webp`), null);
      assert.ok(await processed.head(kept.key));
    });
  });
}
