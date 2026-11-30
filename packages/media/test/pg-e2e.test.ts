import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import sharp from "sharp";
import { JobWorker, LocalFsStorage, NoopScanner, type Database, type UploadParams } from "@nexus-cms/core";
import { PgDatabase, PostgresJobQueue } from "@nexus-cms/adapter-postgres";
import {
  cleanupAbandonedUploads,
  completeUpload,
  createMediaProcessHandler,
  createUploadSession,
  getUploadStatus,
  MEDIA_PROCESS_JOB,
  PostgresMediaRepository,
} from "../src/index.ts";

const url = process.env.DATABASE_URL;
const SECRET = "e".repeat(40);

if (!url) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("media e2e (postgres)", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  describe("media pipeline end to end on PostgreSQL", () => {
    const pool = new pg.Pool({ connectionString: url, max: 6 });
    const db: Database = new PgDatabase({ pool });
    const queue = new PostgresJobQueue({ db });
    const repo = new PostgresMediaRepository({ db });
    let dirs: string[] = [];
    let quarantine: LocalFsStorage;
    let processed: LocalFsStorage;
    let worker: JobWorker;

    const ids = { owner: randomUUID(), viewer: randomUUID(), other: randomUUID() };
    let siteId = "";
    let orgId = "";

    before(async () => {
      dirs = [await mkdtemp(join(tmpdir(), "nexus-eq-")), await mkdtemp(join(tmpdir(), "nexus-ep-"))];
      quarantine = new LocalFsStorage({ rootDir: dirs[0]!, publicBaseUrl: "http://app", signingSecret: SECRET });
      processed = new LocalFsStorage({ rootDir: dirs[1]!, publicBaseUrl: "http://app", signingSecret: SECRET });
      worker = new JobWorker({
        queue,
        handlers: {
          [MEDIA_PROCESS_JOB]: createMediaProcessHandler({
            quarantine,
            processed,
            scanner: new NoopScanner({ iUnderstandThisDoesNotScan: true }, { NODE_ENV: "test" }),
            repo,
          }),
        },
      });
      await db.asService(async (tx) => {
        for (const [name, id] of Object.entries(ids)) {
          await tx.query(`insert into public.users (id, email, email_verified_at) values ($1, $2, now())`, [id, `${name}-${id}@example.com`]);
        }
      });
      orgId = await db.asUser(
        ids.owner,
        async (tx) =>
          (await tx.query<{ id: string }>(`select public.create_organization('Media Org', $1) as id`, [`media-${ids.owner.slice(0, 8)}`])).rows[0]!.id,
      );
      siteId = await db.asUser(
        ids.owner,
        async (tx) => (await tx.query<{ id: string }>(`select public.create_site($1, 'Media Site', 'media-site') as id`, [orgId])).rows[0]!.id,
      );
      await db.asService((tx) =>
        tx.query(`insert into public.organization_members (organization_id, user_id, role_key) values ($1, $2, 'VIEWER')`, [orgId, ids.viewer]),
      );
    });

    after(async () => {
      await db.asService(async (tx) => {
        await tx.query(`delete from public.background_jobs`);
        await tx.query(`delete from public.organizations where id = $1`, [orgId]);
        await tx.query(`delete from public.users where id = any($1::uuid[])`, [Object.values(ids)]);
      });
      await pool.end();
      await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
    });

    const sessionDeps = () => ({ db, quarantine });
    const paramsFrom = (u: string): UploadParams => {
      const q = new URL(u).searchParams;
      return { key: q.get("key")!, contentType: q.get("ct")!, sizeBytes: Number(q.get("size")), exp: Number(q.get("exp")), sig: q.get("sig")! };
    };
    /** What the browser does: PUT the bytes to the signed target. */
    const browserUpload = async (target: { url: string }, body: Uint8Array, contentType: string) =>
      quarantine.acceptUpload(paramsFrom(target.url), body, contentType);
    const png = () =>
      sharp({ create: { width: 300, height: 200, channels: 3, background: "#4488cc" } })
        .png()
        .toBuffer();
    const drain = async () => {
      let n = 0;
      for (let i = 0; i < 5; i++) n += await worker.runOnce();
      return n;
    };

    it("upload session -> browser upload -> complete -> worker -> READY with variants in the database", async () => {
      const bytes = await png();
      const s = await createUploadSession(sessionDeps(), {
        userId: ids.owner,
        siteId,
        filename: "hero.png",
        mimeType: "image/png",
        sizeBytes: bytes.byteLength,
      });
      assert.ok(s.ok, JSON.stringify(s));
      const { uploadId, target } = s.value;
      assert.equal((await getUploadStatus(db, { userId: ids.owner, uploadId }))?.status, "PENDING_UPLOAD");

      const early = await completeUpload({ db, quarantine, queue }, { userId: ids.owner, uploadId });
      assert.ok(!early.ok && early.error.code === "not_uploaded", "cannot complete before the file arrives");

      assert.ok((await browserUpload(target, bytes, "image/png")).ok);
      const done = await completeUpload({ db, quarantine, queue }, { userId: ids.owner, uploadId });
      assert.ok(done.ok);
      await completeUpload({ db, quarantine, queue }, { userId: ids.owner, uploadId }); // duplicate click / retry
      assert.equal(
        await db.asService(
          async (tx) => (await tx.query(`select 1 from public.background_jobs where idempotency_key = $1`, [`${MEDIA_PROCESS_JOB}:${uploadId}`])).rowCount,
        ),
        1,
        "duplicate completion enqueues one job",
      );

      assert.notEqual((await getUploadStatus(db, { userId: ids.owner, uploadId }))?.status, "READY", "not READY before the worker runs");
      assert.equal(await drain(), 1);

      const status = await getUploadStatus(db, { userId: ids.owner, uploadId });
      assert.equal(status?.status, "READY");
      assert.ok(status?.assetId);
      const rows = await db.asUser(ids.owner, (tx) =>
        tx.query<{ variant: string; format: string; storage_key: string }>(
          `select variant, format, storage_key from public.media_variants where asset_id = $1`,
          [status!.assetId],
        ),
      );
      assert.equal(rows.rowCount, 9);
      for (const r of rows.rows) assert.ok(await processed.head(r.storage_key), `object exists: ${r.storage_key}`);
      const asset = await db.asUser(ids.owner, (tx) =>
        tx.query<{ status: string; checksum_sha256: string; width: number }>(`select status, checksum_sha256, width from public.media_assets where id = $1`, [
          status!.assetId,
        ]),
      );
      assert.deepEqual([asset.rows[0]?.status, asset.rows[0]?.width], ["READY", 300]);
      assert.match(asset.rows[0]!.checksum_sha256, /^[0-9a-f]{64}$/);
    });

    it("a disguised file is REJECTED end to end and never becomes an asset with variants", async () => {
      const bytes = new TextEncoder().encode("<html><script>alert('xss')</script></html>");
      const s = await createUploadSession(sessionDeps(), {
        userId: ids.owner,
        siteId,
        filename: "evil.png",
        mimeType: "image/png",
        sizeBytes: bytes.byteLength,
      });
      assert.ok(s.ok);
      assert.ok((await browserUpload(s.value.target, bytes, "image/png")).ok);
      assert.ok((await completeUpload({ db, quarantine, queue }, { userId: ids.owner, uploadId: s.value.uploadId })).ok);
      await drain();
      const status = await getUploadStatus(db, { userId: ids.owner, uploadId: s.value.uploadId });
      assert.equal(status?.status, "REJECTED");
      assert.match(status?.rejectionReason ?? "", /unsupported or unrecognized/);
      const variants = await db.asService((tx) => tx.query(`select 1 from public.media_variants where asset_id = $1`, [status!.assetId]));
      assert.equal(variants.rowCount, 0);
      assert.equal(await quarantine.head(`quarantine/${orgId}/${s.value.uploadId}/evil.png`), null, "removed from quarantine");
    });

    describe("authorization", () => {
      it("a user from another organization cannot create sessions, see status, or complete uploads", async () => {
        const denied = await createUploadSession(sessionDeps(), { userId: ids.other, siteId, filename: "a.png", mimeType: "image/png", sizeBytes: 10 });
        assert.ok(!denied.ok && denied.error.code === "forbidden");

        const bytes = await png();
        const s = await createUploadSession(sessionDeps(), {
          userId: ids.owner,
          siteId,
          filename: "private.png",
          mimeType: "image/png",
          sizeBytes: bytes.byteLength,
        });
        assert.ok(s.ok);
        assert.equal(await getUploadStatus(db, { userId: ids.other, uploadId: s.value.uploadId }), null);
        const c = await completeUpload({ db, quarantine, queue }, { userId: ids.other, uploadId: s.value.uploadId });
        assert.ok(!c.ok && c.error.code === "not_found");
      });

      it("a VIEWER (no media.upload permission) is refused by the database", async () => {
        const r = await createUploadSession(sessionDeps(), { userId: ids.viewer, siteId, filename: "a.png", mimeType: "image/png", sizeBytes: 10 });
        assert.ok(!r.ok && r.error.code === "forbidden");
      });

      it("a member who is not the uploader cannot complete someone else's upload", async () => {
        const bytes = await png();
        const s = await createUploadSession(sessionDeps(), {
          userId: ids.owner,
          siteId,
          filename: "mine.png",
          mimeType: "image/png",
          sizeBytes: bytes.byteLength,
        });
        assert.ok(s.ok);
        const c = await completeUpload({ db, quarantine, queue }, { userId: ids.viewer, uploadId: s.value.uploadId });
        assert.ok(!c.ok && ["forbidden", "not_found"].includes(c.error.code));
      });
    });

    describe("abandoned uploads", () => {
      it("cleanup removes stale uploads from quarantine and marks them FAILED, leaving fresh ones alone", async () => {
        const stale = await createUploadSession(sessionDeps(), { userId: ids.owner, siteId, filename: "stale.png", mimeType: "image/png", sizeBytes: 4 });
        const fresh = await createUploadSession(sessionDeps(), { userId: ids.owner, siteId, filename: "fresh.png", mimeType: "image/png", sizeBytes: 4 });
        assert.ok(stale.ok && fresh.ok);
        for (const s of [stale, fresh]) assert.ok((await browserUpload((s as typeof stale & { ok: true }).value.target, new Uint8Array(4), "image/png")).ok);
        await db.asService((tx) => tx.query(`update public.media_uploads set created_at = now() - interval '3 days' where id = $1`, [stale.value.uploadId]));
        const staleKey = `quarantine/${orgId}/${stale.value.uploadId}/stale.png`;
        const freshKey = `quarantine/${orgId}/${fresh.value.uploadId}/fresh.png`;
        assert.ok(await quarantine.head(staleKey));

        const n = await cleanupAbandonedUploads({ db, quarantine });
        assert.ok(n >= 1);
        assert.equal(await quarantine.head(staleKey), null);
        assert.ok(await quarantine.head(freshKey), "recent uploads are untouched");
        assert.equal((await getUploadStatus(db, { userId: ids.owner, uploadId: stale.value.uploadId }))?.status, "FAILED");
        assert.equal((await getUploadStatus(db, { userId: ids.owner, uploadId: fresh.value.uploadId }))?.status, "PENDING_UPLOAD");
        assert.equal(await cleanupAbandonedUploads({ db, quarantine }), 0, "idempotent");
      });
    });

    describe("session input validation", () => {
      // siteId is assigned in before(); read it lazily, not while the suite is being collected.
      const base = () => ({ userId: ids.owner, siteId });
      const code = async (over: { filename: string; mimeType: string; sizeBytes: number }) => {
        const r = await createUploadSession(sessionDeps(), { ...base(), ...over });
        return r.ok ? "ok" : r.error.code;
      };
      it("rejects unsupported types, mismatched MIME, zero/oversized files, bad site ids", async () => {
        assert.equal(await code({ filename: "run.exe", mimeType: "application/octet-stream", sizeBytes: 10 }), "invalid_input");
        assert.equal(await code({ filename: "a.png", mimeType: "image/jpeg", sizeBytes: 10 }), "invalid_input");
        assert.equal(await code({ filename: "a.png", mimeType: "image/png", sizeBytes: 0 }), "invalid_input");
        assert.equal(await code({ filename: "a.png", mimeType: "image/png", sizeBytes: 10 ** 9 }), "invalid_input");
        const bad = await createUploadSession(sessionDeps(), {
          userId: ids.owner,
          siteId: "not-a-uuid",
          filename: "a.png",
          mimeType: "image/png",
          sizeBytes: 5,
        });
        assert.ok(!bad.ok && bad.error.code === "invalid_input");
      });

      it("a path-traversal filename cannot escape the upload's own quarantine folder", async () => {
        const r = await createUploadSession(sessionDeps(), { ...base(), filename: "../../../etc/evil.png", mimeType: "image/png", sizeBytes: 10 });
        assert.ok(r.ok);
        const key = new URL(r.value.target.url).searchParams.get("key")!;
        assert.equal(key, `quarantine/${orgId}/${r.value.uploadId}/evil.png`);
      });

      it("the browser upload target refuses a different size than declared", async () => {
        const r = await createUploadSession(sessionDeps(), { ...base(), filename: "a.png", mimeType: "image/png", sizeBytes: 10 });
        assert.ok(r.ok);
        const up = await browserUpload(r.value.target, new Uint8Array(11), "image/png");
        assert.ok(!up.ok && up.error.code === "size_mismatch");
      });
    });
  });
}
