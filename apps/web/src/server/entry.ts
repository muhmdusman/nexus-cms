import "server-only";
import { cache } from "react";
import { getEntry } from "@nexus-cms/content";
import { entryOptions } from "./blocks";
import { container } from "./container";
import { requireUser } from "./session";

/**
 * Loads an entry for the signed-in user, cached per request. Segment layouts call it before any loading boundary
 * so that entries the user cannot see get a real 404 status instead of a streamed 200 with a not-found page.
 */
export const loadEntry = cache(async (entryId: string, next: string) => {
  const user = await requireUser(next);
  return { user, result: await getEntry(container().db, user.id, entryId, entryOptions) };
});
