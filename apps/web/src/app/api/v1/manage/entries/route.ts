import { z } from "zod";
import { createEntry, getContentType, listEntries } from "@nexus-cms/content";
import { container } from "@/server/container";
import { entryOptions } from "@/server/blocks";
import { ApiProblem, json, paginationMeta, parsePagination, parseWith, queryObject, readJson, unwrap } from "@/server/api";
import { management } from "@/app/api/v1/_lib/server";
import { loadEntryForKey, serializeEntry, serializeListItem } from "@/app/api/v1/_lib/manage";

export const dynamic = "force-dynamic";

const listSchema = z.object({
  type: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,62}$/, "type must be a content type key")
    .optional(),
  status: z.enum(["active", "draft", "published", "scheduled", "archived", "review", "all"]).optional(),
  q: z.string().max(200).optional(),
  sort: z.enum(["updated", "created", "title", "published"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
});

/** Entries of the key's site (content:read). Defaults: status=active (everything except archived), sort=updated desc. */
export function GET(request: Request): Promise<Response> {
  return management(request, "content:read", async (principal) => {
    const q = queryObject(new URL(request.url).searchParams);
    const page = parsePagination(q, { pageAligned: true });
    const f = parseWith(listSchema, { type: q.type, status: q.status, q: q.q, sort: q.sort, dir: q.dir }, "Invalid filter");
    const r = unwrap(await listEntries(container().db, principal.userId, { siteId: principal.siteId, ...f, page: page.page, pageSize: page.limit }));
    return json("management", { items: r.items.map(serializeListItem), pagination: paginationMeta(page, r.total) });
  });
}

const createSchema = z
  .object({
    typeKey: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/, "typeKey must be a content type key"),
    title: z.string().min(1).max(200),
    slug: z.string().max(80).optional(),
    summary: z.string().max(1000).optional(),
    document: z.unknown().optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/** Creates a draft in the key's site (content:write). Answers 201 with the full entry. */
export function POST(request: Request): Promise<Response> {
  return management(request, "content:write", async (principal) => {
    const body = parseWith(createSchema, await readJson(request), "Invalid entry");
    const input = {
      siteId: principal.siteId,
      typeKey: body.typeKey,
      title: body.title,
      ...(body.slug !== undefined ? { slug: body.slug } : {}),
      ...(body.summary !== undefined ? { summary: body.summary } : {}),
      ...(body.document !== undefined ? { document: body.document } : {}),
      ...(body.fields !== undefined ? { fields: body.fields } : {}),
    };
    const type = await getContentType(container().db, principal.userId, principal.siteId, body.typeKey);
    if (!type.ok && type.error.code === "not_found")
      throw new ApiProblem("invalid_input", `Unknown content type "${body.typeKey}"`, ["typeKey: unknown content type"]);
    const created = unwrap(await createEntry(container().db, principal.userId, input, entryOptions));
    const entry = await loadEntryForKey(principal, created.id);
    return json("management", { entry: serializeEntry(entry) }, { status: 201, headers: { Location: `/api/v1/manage/entries/${created.id}` } });
  });
}
