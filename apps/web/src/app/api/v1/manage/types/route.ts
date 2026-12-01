import { listContentTypes } from "@nexus-cms/content";
import { container } from "@/server/container";
import { json, unwrap } from "@/server/api";
import { management } from "@/app/api/v1/_lib/server";
import { serializeType } from "@/app/api/v1/_lib/manage";

export const dynamic = "force-dynamic";

/** Content types of the key's site with their field definitions (content:read). Not paginated: a site has few types. */
export function GET(request: Request): Promise<Response> {
  return management(request, "content:read", async (principal) => {
    const types = unwrap(await listContentTypes(container().db, principal.userId, principal.siteId));
    return json("management", { items: types.map(serializeType) });
  });
}
