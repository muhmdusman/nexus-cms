import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { PgDatabase } from "@nexus-cms/adapter-postgres";
import type { Database } from "@nexus-cms/core";
import { getProfile, updateProfile } from "../src/index.ts";

const url = process.env.DATABASE_URL;

if (!url) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("profile (postgres)", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  describe("profile on PostgreSQL", () => {
    const pool = new pg.Pool({ connectionString: url, max: 3 });
    const db: Database = new PgDatabase({ pool });
    const suffix = randomUUID().slice(0, 8);
    const me = randomUUID();
    const other = randomUUID();

    before(async () => {
      await db.asService(async (tx) => {
        await tx.query(`insert into public.users (id, email) values ($1, $2), ($3, $4)`, [
          me,
          `me-${suffix}@example.com`,
          other,
          `other-${suffix}@example.com`,
        ]);
      });
    });
    after(async () => {
      await db.asService((tx) => tx.query(`delete from public.users where id = any($1::uuid[])`, [[me, other]]));
      await pool.end();
    });

    it("reads and updates the own display name, trimming whitespace", async () => {
      const before = await getProfile(db, me);
      assert.ok(before.ok);
      assert.equal(before.value.email, `me-${suffix}@example.com`);
      const r = await updateProfile(db, me, { displayName: "  Ada   Lovelace " });
      assert.deepEqual(r, { ok: true, value: { displayName: "Ada Lovelace" } });
      const after = await getProfile(db, me);
      assert.ok(after.ok && after.value.displayName === "Ada Lovelace");
      const cleared = await updateProfile(db, me, { displayName: "   " });
      assert.ok(cleared.ok && cleared.value.displayName === null);
    });

    it("rejects invalid names", async () => {
      const long = await updateProfile(db, me, { displayName: "x".repeat(81) });
      assert.ok(!long.ok && long.error.code === "invalid_input");
      const ctrl = await updateProfile(db, me, { displayName: "a\u0007b" });
      assert.ok(!ctrl.ok && ctrl.error.code === "invalid_input");
    });

    it("cannot read or change another user's profile (no shared organization)", async () => {
      const read = await getProfile(db, other);
      assert.ok(read.ok, "own row is readable for the owner");
      // `me` acting on `other`: updateProfile always targets the caller's id, so check RLS directly.
      const r = await db.asUser(me, (tx) => tx.query(`update public.profiles set display_name = 'hacked' where id = $1`, [other]));
      assert.equal(r.rowCount, 0);
      const seen = await db.asUser(me, (tx) => tx.query(`select 1 from public.profiles where id = $1`, [other]));
      assert.equal(seen.rowCount, 0);
    });
  });
}
