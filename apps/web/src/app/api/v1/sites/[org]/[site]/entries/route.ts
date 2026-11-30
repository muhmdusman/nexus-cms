import { z } from "zod";
import { listPublished } from "@nexus-cms/content";
import { container } from "@/server/container";
import { json, paginationMeta, parsePagination, parseWith, preflight, queryObject } from "@/server/api";
import { publicEndpoint } from "@/app/api/v1/_lib/server";
import { requirePublicSite, serializeListEntry } from "@/app/api/v1/_lib/public";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ org: string; site: string }> };

const KEY = /^[a-z][a-z0-9_]{0,62}$/;
const filtersSchema = z
  .object({
    type: z.string().regex(KEY, "type must be a content type key").optional(),
    relation: z.string().regex(KEY, "relation must be a field key").optional(),
    target: z
      .string()
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "target must be an entry id")
      .optional(),
  })
  .refine((v) => (v.relation === undefined) === (v.target === undefined), { message: "relation and target must be given together", path: ["target"] });

/** Published entries, newest first. Filter by content type and by relation (`relation=categories&target=<entryId>`). */
export function GET(request: Request, ctx: Ctx): Promise<Response> {
  return publicEndpoint(request, async () => {
    const { org, site } = await ctx.params;
    const q = queryObject(new URL(request.url).searchParams);
    const page = parsePagination(q);
    const f = parseWith(filtersSchema, { type: q.type, relation: q.relation, target: q.target }, "Invalid filter");
    await requirePublicSite(org, site);
    const r = await listPublished(container().db, {
      orgSlug: org,
      siteSlug: site,
      type: f.type ?? null,
      relation: f.relation ?? null,
      target: f.target ?? null,
      limit: page.limit,
      offset: page.offset,
    });
    return json("public", { items: r.items.map((e) => serializeListEntry(org, site, e)), pagination: paginationMeta(page, r.total) });
  });
}

export const OPTIONS = (): Response => preflight();
