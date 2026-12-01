import { ok, type Database } from "@nexus-cms/core";
import { fail, type ContentResult } from "./errors.ts";

export interface Profile {
  id: string;
  email: string;
  displayName: string | null;
  locale: string;
  createdAt: string;
}

/** The signed-in user's own profile (RLS: profiles_select allows the own row). */
export async function getProfile(db: Database, userId: string): Promise<ContentResult<Profile>> {
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; email: string; display_name: string | null; locale: string; created_at: Date }>(
      `select id, email::text as email, display_name, locale, created_at from public.profiles where id = $1`,
      [userId],
    ),
  );
  const row = r.rows[0];
  if (!row) return fail("not_found", "Profile not found");
  return ok({ id: row.id, email: row.email, displayName: row.display_name, locale: row.locale, createdAt: row.created_at.toISOString() });
}

/**
 * Updates the display name of the signed-in user. Runs under their identity; RLS (profiles_update_own) limits the
 * update to their own row. Only the display name is written here: email changes go through the auth provider.
 */
export async function updateProfile(
  db: Database,
  userId: string,
  input: { displayName: string | null },
): Promise<ContentResult<{ displayName: string | null }>> {
  const name = input.displayName?.replace(/\s+/g, " ").trim() || null;
  if (name !== null && name.length > 80) return fail("invalid_input", "Display name must be at most 80 characters");
  if (name !== null && /[\u0000-\u001f\u007f]/.test(name)) return fail("invalid_input", "Display name contains characters that are not allowed");
  const r = await db.asUser(userId, (tx) => tx.query(`update public.profiles set display_name = $2, updated_at = now() where id = $1`, [userId, name]));
  return r.rowCount === 1 ? ok({ displayName: name }) : fail("not_found", "Profile not found");
}
