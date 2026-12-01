import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ok, type Database } from "@nexus-cms/core";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";

export const API_SCOPES = ["content:read", "content:write", "content:publish", "media:read"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export interface ApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdBy: string | null;
}

/** The authenticated principal behind an API key: acts as its creator, limited to the key's site and scopes. */
export interface ApiPrincipal {
  keyId: string;
  siteId: string;
  organizationId: string;
  userId: string;
  scopes: ApiScope[];
}

const sha256 = (s: string): Buffer => createHash("sha256").update(s, "utf8").digest();
const TOKEN_RE = /^nxk_([a-z0-9]{8})_([A-Za-z0-9_-]{43})$/;

export async function listApiKeys(db: Database, userId: string, siteId: string): Promise<ContentResult<{ keys: ApiKeyItem[]; canManage: boolean }>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  return db.asUser(userId, async (tx) => {
    const can = await tx.query<{ ok: boolean }>(`select private.has_permission(organization_id, id, 'apikeys.manage') as ok from public.sites where id = $1`, [
      siteId,
    ]);
    if (!can.rows[0]) return fail("not_found", "Site not found");
    const r = await tx.query<{
      id: string;
      name: string;
      key_prefix: string;
      scopes: ApiScope[];
      created_at: Date;
      last_used_at: Date | null;
      expires_at: Date | null;
      revoked_at: Date | null;
      created_by_email: string | null;
    }>(
      `select k.id, k.name, k.key_prefix, k.scopes, k.created_at, k.last_used_at, k.expires_at, k.revoked_at, p.email::text as created_by_email
         from public.api_keys k left join public.profiles p on p.id = k.created_by where k.site_id = $1 order by k.created_at desc`,
      [siteId],
    );
    return ok({
      canManage: can.rows[0].ok,
      keys: r.rows.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.key_prefix,
        scopes: k.scopes,
        createdAt: k.created_at.toISOString(),
        lastUsedAt: k.last_used_at?.toISOString() ?? null,
        expiresAt: k.expires_at?.toISOString() ?? null,
        revokedAt: k.revoked_at?.toISOString() ?? null,
        createdBy: k.created_by_email,
      })),
    });
  });
}

/** Creates a key. The plaintext token is returned once and only its SHA-256 is stored. */
export async function createApiKey(
  db: Database,
  userId: string,
  input: { siteId: string; name: string; scopes: string[]; expiresInDays?: number | null },
): Promise<ContentResult<{ id: string; token: string }>> {
  if (!UUID_RE.test(input.siteId)) return fail("invalid_input", "siteId must be a uuid");
  const name = input.name.trim();
  if (name.length < 1 || name.length > 80) return fail("invalid_input", "Name must be 1-80 characters");
  const scopes = [...new Set(input.scopes)].filter((s): s is ApiScope => (API_SCOPES as readonly string[]).includes(s));
  if (scopes.length === 0 || scopes.length !== new Set(input.scopes).size) return fail("invalid_input", "Choose at least one valid scope");
  if (input.expiresInDays != null && (!Number.isInteger(input.expiresInDays) || input.expiresInDays < 1 || input.expiresInDays > 3650))
    return fail("invalid_input", "Expiry must be 1-3650 days");
  const prefix = randomBytes(6)
    .toString("base64url")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase()
    .padEnd(8, "0")
    .slice(0, 8);
  const token = `nxk_${prefix}_${randomBytes(32).toString("base64url")}`;
  try {
    const r = await db.asUser(userId, (tx) =>
      tx.query<{ id: string }>(
        `insert into public.api_keys (organization_id, site_id, name, key_prefix, key_hash, scopes, expires_at, created_by)
         select organization_id, id, $2, $3, $4, $5::text[], $6, $7 from public.sites where id = $1 returning id`,
        [input.siteId, name, prefix, sha256(token), scopes, input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null, userId],
      ),
    );
    if (!r.rows[0]) return fail("not_found", "Site not found");
    await db.asUser(userId, (tx) =>
      tx.query(
        `select public.record_audit(organization_id, site_id, 'apikey.create', 'api_key', id::text, jsonb_build_object('name', name, 'scopes', scopes)) from public.api_keys where id = $1`,
        [r.rows[0]!.id],
      ),
    );
    return ok({ id: r.rows[0].id, token });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "Only organization admins can create API keys");
    throw e;
  }
}

export async function revokeApiKey(db: Database, userId: string, input: { siteId: string; id: string }): Promise<ContentResult<{ revoked: true }>> {
  if (!UUID_RE.test(input.siteId) || !UUID_RE.test(input.id)) return fail("invalid_input", "invalid id");
  try {
    const r = await db.asUser(userId, (tx) =>
      tx.query(`update public.api_keys set revoked_at = now() where id = $1 and site_id = $2 and revoked_at is null`, [input.id, input.siteId]),
    );
    if (r.rowCount !== 1) return fail("forbidden", "Key not found or already revoked");
    await db.asUser(userId, (tx) =>
      tx.query(`select public.record_audit(organization_id, site_id, 'apikey.revoke', 'api_key', id::text, '{}'::jsonb) from public.api_keys where id = $1`, [
        input.id,
      ]),
    );
    return ok({ revoked: true as const });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "Only organization admins can revoke API keys");
    throw e;
  }
}

/**
 * Resolves a bearer token. Returns null for malformed, unknown, revoked or expired keys, or when the creator is no
 * longer a member of the organization (their permissions would be empty anyway).
 */
export async function authenticateApiKey(db: Database, token: string): Promise<ApiPrincipal | null> {
  const m = TOKEN_RE.exec(token);
  if (!m) return null;
  const hash = sha256(token);
  const r = await db.asService((tx) =>
    tx.query<{ id: string; site_id: string; organization_id: string; created_by: string | null; scopes: ApiScope[]; key_hash: Buffer; member: boolean }>(
      `update public.api_keys k set last_used_at = now()
        where k.key_hash = $1 and k.revoked_at is null and (k.expires_at is null or k.expires_at > now())
        returning k.id, k.site_id, k.organization_id, k.created_by, k.scopes, k.key_hash,
          exists (select 1 from public.organization_members m where m.organization_id = k.organization_id and m.user_id = k.created_by) as member`,
      [hash],
    ),
  );
  const row = r.rows[0];
  if (!row || !row.created_by || !row.member) return null;
  if (row.key_hash.length !== hash.length || !timingSafeEqual(row.key_hash, hash)) return null;
  return { keyId: row.id, siteId: row.site_id, organizationId: row.organization_id, userId: row.created_by, scopes: row.scopes };
}

export function hasScope(p: ApiPrincipal, scope: ApiScope): boolean {
  return p.scopes.includes(scope);
}
