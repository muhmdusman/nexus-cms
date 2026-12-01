import { test } from "node:test";
import assert from "node:assert/strict";
import {
  backupKey,
  clearBackups,
  decideBackup,
  parseBackup,
  readLatestBackup,
  sameSnapshot,
  stableStringify,
  writeBackup,
  type BackupStorage,
  type DraftBackup,
  type DraftSnapshot,
} from "./draft-backup.ts";

class MemoryStorage implements BackupStorage {
  private map = new Map<string, string>();
  failWrites = false;
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.failWrites) throw new Error("QuotaExceededError");
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  keys() {
    return [...this.map.keys()];
  }
}

const ENTRY = "11111111-1111-4111-8111-111111111111";
const snap = (over: Partial<DraftSnapshot> = {}): DraftSnapshot => ({
  title: "Hello",
  slug: "hello",
  summary: "",
  featuredMediaId: null,
  seo: { seoTitle: null, metaDescription: null, canonicalUrl: null, robotsIndex: true, robotsFollow: true, ogImageMediaId: null, focusKeyword: null },
  fields: {},
  relations: {},
  document: { version: 1, type: "doc", content: [{ type: "paragraph" }] },
  ...over,
});
const backup = (over: Partial<DraftBackup> = {}): DraftBackup => ({
  v: 1,
  entryId: ENTRY,
  baseUpdatedAt: "2026-01-01T10:00:00.000Z",
  savedAt: Date.parse("2026-01-01T10:05:00.000Z"),
  snapshot: snap({ title: "Hello edited" }),
  ...over,
});

test("decideBackup: no backup, same content", () => {
  assert.deepEqual(decideBackup(null, { updatedAt: "2026-01-01T10:00:00.000Z", snapshot: snap() }), { offer: false, reason: "none" });
  assert.deepEqual(decideBackup(backup({ snapshot: snap() }), { updatedAt: "2026-01-01T10:00:00.000Z", snapshot: snap() }), { offer: false, reason: "same" });
});

test("decideBackup: unsaved changes on top of the current server version are offered", () => {
  assert.deepEqual(decideBackup(backup({ savedAt: 0 }), { updatedAt: "2026-01-01T10:00:00.000Z", snapshot: snap() }), { offer: true, serverChanged: false });
  // Different string forms of the same instant count as the same version.
  assert.deepEqual(decideBackup(backup({ baseUpdatedAt: "2026-01-01T11:00:00+01:00" }), { updatedAt: "2026-01-01T10:00:00.000Z", snapshot: snap() }), {
    offer: true,
    serverChanged: false,
  });
});

test("decideBackup: server moved on", () => {
  const server = { updatedAt: "2026-01-01T10:10:00.000Z", snapshot: snap() };
  assert.deepEqual(decideBackup(backup(), server), { offer: false, reason: "older" });
  assert.deepEqual(decideBackup(backup({ savedAt: Date.parse("2026-01-01T10:11:00.000Z") }), server), { offer: true, serverChanged: true });
});

test("sameSnapshot ignores key order and relation display data", () => {
  const a = snap({ relations: { tags: [{ id: "a", title: "A", typeKey: "tag", status: "draft" }] }, fields: { x: 1, y: "b" } });
  const b = snap({ relations: { tags: [{ id: "a", title: "Renamed", typeKey: "tag", status: "published" }], empty: [] }, fields: { y: "b", x: 1 } });
  assert.equal(sameSnapshot(a, b), true);
  assert.equal(sameSnapshot(a, snap({ relations: { tags: [{ id: "b", title: "A", typeKey: "tag", status: "draft" }] }, fields: { x: 1, y: "b" } })), false);
  assert.equal(stableStringify({ b: 1, a: [1, { d: 2, c: undefined }] }), '{"a":[1,{"d":2}],"b":1}');
});

test("write keeps one backup per entry; read picks it; clear removes it", () => {
  const s = new MemoryStorage();
  s.setItem("other", "x");
  assert.equal(writeBackup(s, backup()), true);
  assert.equal(writeBackup(s, backup({ baseUpdatedAt: "2026-01-01T10:06:00.000Z", savedAt: 99 })), true);
  assert.deepEqual(s.keys().sort(), [backupKey(ENTRY, "2026-01-01T10:06:00.000Z"), "other"].sort());
  assert.equal(readLatestBackup(s, ENTRY)?.savedAt, 99);
  clearBackups(s, ENTRY);
  assert.deepEqual(s.keys(), ["other"]);
  assert.equal(readLatestBackup(s, ENTRY), null);
});

test("write reports storage failures instead of throwing", () => {
  const s = new MemoryStorage();
  s.failWrites = true;
  assert.equal(writeBackup(s, backup()), false);
});

test("parseBackup rejects malformed data and other entries", () => {
  assert.equal(parseBackup(null, ENTRY), null);
  assert.equal(parseBackup("{not json", ENTRY), null);
  assert.equal(parseBackup(JSON.stringify({ ...backup(), entryId: "x" }), ENTRY), null);
  assert.equal(parseBackup(JSON.stringify({ ...backup(), savedAt: "soon" }), ENTRY), null);
  assert.equal(parseBackup(JSON.stringify({ ...backup(), snapshot: { title: 1 } }), ENTRY), null);
  assert.equal(parseBackup(JSON.stringify(backup()), ENTRY)?.snapshot.title, "Hello edited");
});
