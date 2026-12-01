import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { MigrationError, runMigrations } from "../src/index.ts";

const adminUrl = process.env.DATABASE_URL;

if (!adminUrl) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("migration runner", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  const withDb = (name: string): string => {
    const u = new URL(adminUrl);
    u.pathname = `/${name}`;
    return u.toString();
  };

  describe("runMigrations (throwaway databases)", () => {
    const admin = new pg.Client({ connectionString: withDb("postgres") });
    const created: string[] = [];
    let dir = "";

    before(async () => {
      await admin.connect();
      dir = await mkdtemp(join(tmpdir(), "nexus-mig-"));
    });
    after(async () => {
      for (const db of created) await admin.query(`drop database if exists "${db}" with (force)`);
      await admin.end();
      await rm(dir, { recursive: true, force: true });
    });

    async function freshDb(): Promise<string> {
      const name = `nexus_mig_${randomBytes(5).toString("hex")}`;
      await admin.query(`create database "${name}"`);
      created.push(name);
      return withDb(name);
    }
    const write = (name: string, sql: string) => writeFile(join(dir, name), sql);
    const tables = async (url: string): Promise<string[]> => {
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      try {
        return (await c.query<{ table_name: string }>("select table_name from information_schema.tables where table_schema = 'public' order by 1")).rows.map(
          (r) => r.table_name,
        );
      } finally {
        await c.end();
      }
    };

    it("applies files in order, records them, and is idempotent", async () => {
      await rm(dir, { recursive: true, force: true });
      dir = await mkdtemp(join(tmpdir(), "nexus-mig-"));
      await write("20260101000002_second.sql", "create table b (id int references a (id));");
      await write("20260101000001_first.sql", "create table a (id int primary key);");
      const url = await freshDb();
      const first = await runMigrations({ connectionString: url, directory: dir });
      assert.deepEqual(first.applied, ["20260101000001_first.sql", "20260101000002_second.sql"]);
      const second = await runMigrations({ connectionString: url, directory: dir });
      assert.deepEqual(second.applied, []);
      assert.equal(second.alreadyApplied.length, 2);
      assert.deepEqual(await tables(url), ["a", "b", "schema_migrations"]);
    });

    it("applies only new files on later runs", async () => {
      const url = await freshDb();
      await runMigrations({ connectionString: url, directory: dir });
      await write("20260101000003_third.sql", "create table c (id int);");
      const r = await runMigrations({ connectionString: url, directory: dir });
      assert.deepEqual(r.applied, ["20260101000003_third.sql"]);
    });

    it("refuses to continue when an applied migration was edited", async () => {
      const url = await freshDb();
      await runMigrations({ connectionString: url, directory: dir });
      await write("20260101000001_first.sql", "create table a (id int primary key, sneaky text);");
      await assert.rejects(
        runMigrations({ connectionString: url, directory: dir }),
        (e: unknown) => e instanceof MigrationError && /immutable/.test(e.message),
      );
      await write("20260101000001_first.sql", "create table a (id int primary key);"); // restore for later tests
    });

    it("refuses when an applied migration file has disappeared", async () => {
      const url = await freshDb();
      await runMigrations({ connectionString: url, directory: dir });
      const other = await mkdtemp(join(tmpdir(), "nexus-mig-"));
      try {
        await writeFile(join(other, "20260101000001_first.sql"), "create table a (id int primary key);");
        await assert.rejects(runMigrations({ connectionString: url, directory: other }), /missing/);
      } finally {
        await rm(other, { recursive: true, force: true });
      }
    });

    it("rolls back a failing migration completely and does not record it", async () => {
      const url = await freshDb();
      await write("20260101000009_broken.sql", "create table half_done (id int); select 1/0;");
      await assert.rejects(
        runMigrations({ connectionString: url, directory: dir }),
        (e: unknown) => e instanceof MigrationError && /rolled back/.test(e.message),
      );
      assert.ok(!(await tables(url)).includes("half_done"), "partial changes are rolled back");
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      const recorded = (await c.query<{ version: string }>("select version from public.schema_migrations order by 1")).rows.map((r) => r.version);
      await c.end();
      assert.ok(!recorded.includes("20260101000009_broken.sql"), "the failed migration is not recorded");
      assert.equal(recorded.length, 3, "the migrations before it were kept");
      // Fix forward: replace the broken file (it was never applied, so editing it is allowed) and run again.
      await write("20260101000009_broken.sql", "create table fixed (id int);");
      const r = await runMigrations({ connectionString: url, directory: dir });
      assert.deepEqual(r.applied, ["20260101000009_broken.sql"]);
      await rm(join(dir, "20260101000009_broken.sql"));
    });

    it("rejects badly named files", async () => {
      const url = await freshDb();
      await write("oops.sql", "select 1;");
      await assert.rejects(runMigrations({ connectionString: url, directory: dir }), /file names must look like/);
      await rm(join(dir, "oops.sql"));
    });

    it("concurrent runners apply each migration exactly once", async () => {
      const url = await freshDb();
      const results = await Promise.all(Array.from({ length: 4 }, () => runMigrations({ connectionString: url, directory: dir })));
      const total = results.flatMap((r) => r.applied);
      assert.equal(new Set(total).size, total.length, "no migration applied twice");
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      const count = (await c.query("select 1 from public.schema_migrations")).rowCount;
      await c.end();
      assert.equal(count, total.length);
    });

    it("the repository's real migrations apply cleanly to an empty database", async () => {
      const url = await freshDb();
      const real = resolve(import.meta.dirname, "../../../database/migrations");
      const r = await runMigrations({ connectionString: url, directory: real });
      assert.ok(r.applied.length >= 4);
      const t = await tables(url);
      for (const expected of ["users", "organizations", "sites", "content_entries", "media_assets", "schema_migrations"])
        assert.ok(t.includes(expected), expected);
      assert.equal((await runMigrations({ connectionString: url, directory: real })).applied.length, 0);
    });
  });
}
