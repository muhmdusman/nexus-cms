import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { PgDatabase } from "@nexus-cms/adapter-postgres";
import { MemoryEmailSender, type Database } from "@nexus-cms/core";
import {
  acceptInvitation,
  changeMemberRole,
  createOrganization,
  inviteMember,
  listMembers,
  listMyOrganizations,
  removeMember,
  revokeInvitation,
} from "../src/index.ts";

const url = process.env.DATABASE_URL;

if (!url) {
  if (process.env.NEXUS_REQUIRE_DB === "1") throw new Error("DATABASE_URL is required (NEXUS_REQUIRE_DB=1)");
  describe("members (postgres)", () => it("skipped: set DATABASE_URL to run", { skip: true }, () => {}));
} else {
  describe("members and invitations on PostgreSQL", () => {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    const db: Database = new PgDatabase({ pool });
    const mail = new MemoryEmailSender();
    const suffix = randomUUID().slice(0, 8);
    const u = { owner: randomUUID(), invitee: randomUUID(), stranger: randomUUID(), editor: randomUUID() };
    const emailOf = (k: keyof typeof u) => `${k}-${suffix}@example.com`;
    let orgId = "";
    const deps = () => ({ db, email: mail, appUrl: "http://localhost:3000" });
    const tokenTo = (to: string): string => {
      const m = [...mail.sent].reverse().find((x) => x.to === to);
      const t = m && /token=([\w-]+)/.exec(m.text)?.[1];
      if (!t) throw new Error(`no invitation emailed to ${to}`);
      return t;
    };

    before(async () => {
      await db.asService(async (tx) => {
        for (const [k, id] of Object.entries(u)) await tx.query(`insert into public.users (id, email) values ($1, $2)`, [id, emailOf(k as keyof typeof u)]); // email NOT verified
      });
      const org = await createOrganization(db, u.owner, { name: `Members Org ${suffix}` });
      assert.ok(org.ok);
      orgId = org.value.id;
    });
    after(async () => {
      await db.asService(async (tx) => {
        await tx.query(`delete from public.organizations where id = $1`, [orgId]);
        await tx.query(`delete from public.users where id = any($1::uuid[])`, [Object.values(u)]);
      });
      await pool.end();
    });

    it("an admin invites by email; the invitee accepts and joins with the chosen role", async () => {
      const r = await inviteMember(deps(), { userId: u.owner, organizationId: orgId, email: emailOf("invitee").toUpperCase(), role: "EDITOR" });
      assert.ok(r.ok, JSON.stringify(r));
      const sent = mail.sent.find((m) => m.to === emailOf("invitee"));
      assert.ok(sent, "email goes to the normalized address");
      assert.match(sent.subject, /invited to Members Org/);
      assert.match(sent.text, /http:\/\/localhost:3000\/invite\/accept\?token=/);

      const listed = await listMembers(db, u.owner, orgId);
      assert.ok(listed.ok && listed.value.canManage);
      assert.equal(listed.value.invitations.length, 1);

      const accepted = await acceptInvitation(db, u.invitee, tokenTo(emailOf("invitee")));
      assert.ok(accepted.ok && accepted.value.organizationId === orgId);
      const after = await listMembers(db, u.owner, orgId);
      assert.ok(after.ok);
      assert.equal(after.value.invitations.length, 0);
      assert.deepEqual(after.value.members.map((m) => m.role).sort(), ["EDITOR", "ORGANIZATION_ADMIN"]);
      // The invitee can now see the organization, and accepting verified their address.
      assert.equal((await listMyOrganizations(db, u.invitee)).length, 1);
      const verified = await db.asService((tx) => tx.query(`select email_verified_at from public.users where id = $1`, [u.invitee]));
      assert.ok(verified.rows[0] && (verified.rows[0] as { email_verified_at: Date | null }).email_verified_at);
    });

    it("an invitation works once and only for the invited address", async () => {
      const r = await inviteMember(deps(), { userId: u.owner, organizationId: orgId, email: emailOf("stranger"), role: "VIEWER" });
      assert.ok(r.ok);
      const token = tokenTo(emailOf("stranger"));
      const wrong = await acceptInvitation(db, u.editor, token); // a different signed-in user has the link
      assert.ok(!wrong.ok && wrong.error.code === "invalid_input");
      assert.ok((await acceptInvitation(db, u.stranger, token)).ok);
      const again = await acceptInvitation(db, u.stranger, token);
      assert.ok(!again.ok);
      assert.ok(!(await acceptInvitation(db, u.stranger, "x".repeat(43))).ok, "unknown token");
      assert.ok(!(await acceptInvitation(db, u.stranger, "short")).ok);
    });

    it("re-inviting replaces the older link; revoked links stop working", async () => {
      await inviteMember(deps(), { userId: u.owner, organizationId: orgId, email: emailOf("editor"), role: "AUTHOR" });
      const first = tokenTo(emailOf("editor"));
      await inviteMember(deps(), { userId: u.owner, organizationId: orgId, email: emailOf("editor"), role: "AUTHOR" });
      const second = tokenTo(emailOf("editor"));
      assert.notEqual(first, second);
      assert.ok(!(await acceptInvitation(db, u.editor, first)).ok, "old link is dead");
      const pending = await listMembers(db, u.owner, orgId);
      assert.ok(pending.ok);
      const inv = pending.value.invitations.find((i) => i.email === emailOf("editor"));
      assert.ok(inv);
      assert.ok((await revokeInvitation(db, u.owner, inv.id)).ok);
      assert.ok(!(await acceptInvitation(db, u.editor, second)).ok, "revoked link is dead");
      assert.ok(!(await revokeInvitation(db, u.owner, inv.id)).ok);
    });

    it("people without permission cannot invite, list invitations, or change roles", async () => {
      const denied = await inviteMember(deps(), { userId: u.stranger, organizationId: orgId, email: "someone@example.com", role: "VIEWER" }); // stranger is a VIEWER
      assert.ok(!denied.ok && denied.error.code === "forbidden");
      const viewerList = await listMembers(db, u.stranger, orgId);
      assert.ok(viewerList.ok && !viewerList.value.canManage && viewerList.value.invitations.length === 0);
      const change = await changeMemberRole(db, u.invitee, { organizationId: orgId, memberId: u.stranger, role: "ORGANIZATION_ADMIN" });
      assert.ok(!change.ok);
      const outsider = await listMembers(db, randomUUID(), orgId);
      assert.ok(!outsider.ok && outsider.error.code === "not_found");
    });

    it("invalid input is refused before touching the database", async () => {
      for (const email of ["", "not-an-email", "a@b", "a@example.com, b@example.com"]) {
        const r = await inviteMember(deps(), { userId: u.owner, organizationId: orgId, email, role: "EDITOR" });
        assert.ok(!r.ok && r.error.code === "invalid_input", email);
      }
      const superAdmin = await inviteMember(deps(), { userId: u.owner, organizationId: orgId, email: "x@example.com", role: "SUPER_ADMIN" });
      assert.ok(!superAdmin.ok && superAdmin.error.code === "invalid_input", "SUPER_ADMIN is not assignable");
      const existing = await inviteMember(deps(), { userId: u.owner, organizationId: orgId, email: emailOf("invitee"), role: "EDITOR" });
      assert.ok(!existing.ok && /already a member/.test(existing.error.message));
    });

    it("roles change, members are removed, and the last admin is protected", async () => {
      const promoted = await changeMemberRole(db, u.owner, { organizationId: orgId, memberId: u.invitee, role: "SITE_ADMIN" });
      assert.ok(promoted.ok);
      const demoteSelf = await changeMemberRole(db, u.owner, { organizationId: orgId, memberId: u.owner, role: "EDITOR" });
      assert.ok(!demoteSelf.ok && /at least one organization admin/.test(demoteSelf.error.message));
      const leave = await removeMember(db, u.owner, { organizationId: orgId, memberId: u.owner });
      assert.ok(!leave.ok);
      const removed = await removeMember(db, u.owner, { organizationId: orgId, memberId: u.stranger });
      assert.ok(removed.ok);
      assert.equal((await listMyOrganizations(db, u.stranger)).length, 0, "removed member loses access immediately");
      const viewerRemove = await removeMember(db, u.invitee, { organizationId: orgId, memberId: u.owner });
      assert.ok(!viewerRemove.ok, "a site admin cannot remove the organization admin");
    });
  });
}
