/**
 * Local draft recovery for the entry editor. Pure helpers (no React, no DOM globals): the storage is passed in,
 * so they run under `node --test` with an in-memory storage.
 *
 * One backup per entry is kept under `nexus:draft:<entryId>:<baseUpdatedAt>`, where `baseUpdatedAt` is the server
 * `updatedAt` the unsaved changes were made on top of.
 */

export interface DraftRelation {
  id: string;
  title: string;
  typeKey: string;
  status: string;
}

/** Everything the editor saves, in a serializable form. */
export interface DraftSnapshot {
  title: string;
  slug: string;
  summary: string;
  featuredMediaId: string | null;
  seo: {
    seoTitle: string | null;
    metaDescription: string | null;
    canonicalUrl: string | null;
    robotsIndex: boolean;
    robotsFollow: boolean;
    ogImageMediaId: string | null;
    focusKeyword: string | null;
  };
  fields: Record<string, string | number | boolean>;
  relations: Record<string, DraftRelation[]>;
  /** The editor document, or null for content types without a body. */
  document: unknown;
}

export interface DraftBackup {
  v: 1;
  entryId: string;
  baseUpdatedAt: string;
  /** Client clock, milliseconds since the epoch. */
  savedAt: number;
  snapshot: DraftSnapshot;
}

export type BackupStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

export const BACKUP_PREFIX = "nexus:draft:";

export const backupKey = (entryId: string, baseUpdatedAt: string): string => `${BACKUP_PREFIX}${entryId}:${baseUpdatedAt}`;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Parses a stored backup; anything malformed or belonging to another entry yields null. */
export function parseBackup(raw: string | null, entryId: string): DraftBackup | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(v) || v.v !== 1 || v.entryId !== entryId) return null;
  if (typeof v.baseUpdatedAt !== "string" || typeof v.savedAt !== "number" || !Number.isFinite(v.savedAt)) return null;
  const s = v.snapshot;
  if (!isRecord(s) || typeof s.title !== "string" || typeof s.slug !== "string" || typeof s.summary !== "string") return null;
  if (!isRecord(s.seo) || !isRecord(s.fields) || !isRecord(s.relations)) return null;
  if (s.featuredMediaId !== null && typeof s.featuredMediaId !== "string") return null;
  return v as unknown as DraftBackup;
}

function keysFor(storage: BackupStorage, entryId: string): string[] {
  const prefix = `${BACKUP_PREFIX}${entryId}:`;
  const out: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(prefix)) out.push(k);
  }
  return out;
}

/** The newest valid backup of an entry (by `savedAt`), or null. */
export function readLatestBackup(storage: BackupStorage, entryId: string): DraftBackup | null {
  let best: DraftBackup | null = null;
  for (const k of keysFor(storage, entryId)) {
    const b = parseBackup(storage.getItem(k), entryId);
    if (b && (!best || b.savedAt > best.savedAt)) best = b;
  }
  return best;
}

/** Stores the backup and removes older backups of the same entry. Returns false when storage refuses (quota, privacy mode). */
export function writeBackup(storage: BackupStorage, backup: DraftBackup): boolean {
  const key = backupKey(backup.entryId, backup.baseUpdatedAt);
  try {
    for (const k of keysFor(storage, backup.entryId)) if (k !== key) storage.removeItem(k);
    storage.setItem(key, JSON.stringify(backup));
    return true;
  } catch {
    return false;
  }
}

export function clearBackups(storage: BackupStorage, entryId: string): void {
  try {
    for (const k of keysFor(storage, entryId)) storage.removeItem(k);
  } catch {
    // Storage unavailable: nothing to clear.
  }
}

/** JSON with object keys sorted, so equal values compare equal regardless of key order. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Compares what would be saved: relations by id only (titles are display data). */
export function sameSnapshot(a: DraftSnapshot, b: DraftSnapshot): boolean {
  const norm = (s: DraftSnapshot) => ({
    ...s,
    relations: Object.fromEntries(
      Object.entries(s.relations)
        .map(([k, v]) => [k, v.map((x) => x.id)])
        .filter(([, v]) => (v as string[]).length > 0),
    ),
  });
  return stableStringify(norm(a)) === stableStringify(norm(b));
}

export type BackupDecision = { offer: false; reason: "none" | "same" | "older" } | { offer: true; serverChanged: boolean };

/**
 * Whether to offer restoring a local backup over the server copy.
 * - Same content as the server: nothing to restore.
 * - Made on top of the current server version: the changes never reached the server, offer it.
 * - The server moved on since: offer it only if the backup was written after the server's last change
 *   (and say that the server changed, so the user knows restoring overwrites newer server edits).
 */
export function decideBackup(backup: DraftBackup | null, server: { updatedAt: string; snapshot: DraftSnapshot }): BackupDecision {
  if (!backup) return { offer: false, reason: "none" };
  if (sameSnapshot(backup.snapshot, server.snapshot)) return { offer: false, reason: "same" };
  const base = Date.parse(backup.baseUpdatedAt);
  const current = Date.parse(server.updatedAt);
  const serverChanged = !(Number.isFinite(base) && Number.isFinite(current) && base === current);
  if (!serverChanged) return { offer: true, serverChanged: false };
  if (Number.isFinite(current) && backup.savedAt > current) return { offer: true, serverChanged: true };
  return { offer: false, reason: "older" };
}
