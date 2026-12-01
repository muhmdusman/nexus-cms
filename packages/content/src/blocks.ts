import { ok, type Database } from "@nexus-cms/core";
import { sanitizeBlockData, type ValidateOptions } from "@nexus-cms/editor";
import { fail, pgCode, UUID_RE, type ContentResult } from "./errors.ts";

/** Reusable blocks: one stored block referenced from many entries. Edits show up everywhere it is used. */
export interface ReusableBlock {
  id: string;
  name: string;
  blockType: string;
  data: Record<string, unknown>;
  updatedAt: string;
  usageCount: number;
}

export async function listReusableBlocks(db: Database, userId: string, siteId: string): Promise<ContentResult<ReusableBlock[]>> {
  if (!UUID_RE.test(siteId)) return fail("invalid_input", "siteId must be a uuid");
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; name: string; block_type: string; data: Record<string, unknown>; updated_at: Date; usage: string }>(
      `select b.id, b.name, b.block_type, b.data, b.updated_at,
              (select count(*) from public.content_entries e where e.site_id = b.site_id and e.document::text like '%' || b.id::text || '%') as usage
         from public.content_blocks b where b.site_id = $1 order by lower(b.name)`,
      [siteId],
    ),
  );
  return ok(
    r.rows.map((b) => ({ id: b.id, name: b.name, blockType: b.block_type, data: b.data, updatedAt: b.updated_at.toISOString(), usageCount: Number(b.usage) })),
  );
}

export async function getReusableBlocks(
  db: Database,
  userId: string,
  siteId: string,
  ids: string[],
): Promise<Map<string, { blockType: string; data: Record<string, unknown> }>> {
  const out = new Map<string, { blockType: string; data: Record<string, unknown> }>();
  const valid = ids.filter((i) => UUID_RE.test(i));
  if (!UUID_RE.test(siteId) || valid.length === 0) return out;
  const r = await db.asUser(userId, (tx) =>
    tx.query<{ id: string; block_type: string; data: Record<string, unknown> }>(
      `select id, block_type, data from public.content_blocks where site_id = $1 and id = any($2::uuid[])`,
      [siteId, valid],
    ),
  );
  for (const b of r.rows) out.set(b.id, { blockType: b.block_type, data: b.data });
  return out;
}

export async function saveReusableBlock(
  db: Database,
  userId: string,
  input: { siteId: string; id?: string; name: string; blockType: string; data: unknown },
  options: { validateBlock?: NonNullable<ValidateOptions["validateBlock"]> } = {},
): Promise<ContentResult<{ id: string }>> {
  if (!UUID_RE.test(input.siteId) || (input.id && !UUID_RE.test(input.id))) return fail("invalid_input", "invalid id");
  const name = input.name.trim();
  if (name.length < 1 || name.length > 120) return fail("invalid_input", "Name must be 1-120 characters");
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(input.blockType)) return fail("invalid_input", "Unknown block type");
  const shape = sanitizeBlockData(input.data);
  if (!shape.ok) return fail("invalid_input", shape.error);
  const validated = options.validateBlock ? options.validateBlock(input.blockType, shape.value) : shape;
  if (!validated.ok) return fail("invalid_input", validated.error);
  try {
    return await db.asUser(userId, async (tx) => {
      if (input.id) {
        const u = await tx.query<{ id: string }>(
          `update public.content_blocks set name = $3, data = $4::jsonb where id = $1 and site_id = $2 and block_type = $5 returning id`,
          [input.id, input.siteId, name, JSON.stringify(validated.value), input.blockType],
        );
        if (!u.rows[0]) return fail("forbidden", "You cannot edit this block");
        // Published pages that embed this block show its (possibly new) images.
        await tx.query(`select public.publish_reusable_block_media($1)`, [u.rows[0].id]);
        return ok({ id: u.rows[0].id });
      }
      const r = await tx.query<{ id: string }>(
        `insert into public.content_blocks (site_id, organization_id, block_type, name, data, created_by)
         select $1, organization_id, $2, $3, $4::jsonb, $5 from public.sites where id = $1 returning id`,
        [input.siteId, input.blockType, name, JSON.stringify(validated.value), userId],
      );
      return r.rows[0] ? ok({ id: r.rows[0].id }) : fail("not_found", "Site not found");
    });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage reusable blocks on this site");
    if (pgCode(e) === "23505") return fail("slug_taken", "A reusable block with this name already exists");
    throw e;
  }
}

export async function deleteReusableBlock(db: Database, userId: string, input: { siteId: string; id: string }): Promise<ContentResult<{ deleted: true }>> {
  if (!UUID_RE.test(input.siteId) || !UUID_RE.test(input.id)) return fail("invalid_input", "invalid id");
  try {
    return await db.asUser(userId, async (tx) => {
      const used = await tx.query(`select 1 from public.content_entries where site_id = $1 and document::text like '%' || $2 || '%' limit 1`, [
        input.siteId,
        input.id,
      ]);
      if (used.rowCount > 0) return fail("invalid_input", "This block is used by entries. Remove it from them first.");
      const d = await tx.query(`delete from public.content_blocks where id = $1 and site_id = $2`, [input.id, input.siteId]);
      return d.rowCount === 1 ? ok({ deleted: true as const }) : fail("forbidden", "You cannot delete this block");
    });
  } catch (e) {
    if (pgCode(e) === "42501") return fail("forbidden", "You cannot manage reusable blocks on this site");
    throw e;
  }
}
