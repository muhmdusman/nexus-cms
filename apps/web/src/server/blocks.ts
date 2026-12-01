import "server-only";
import { validateBlockData } from "@nexus-cms/blocks";
import type { EntryOptions } from "@nexus-cms/content";

/** Entry options used everywhere on the server: block data is validated against the block registry. */
export const entryOptions: EntryOptions = { validateBlock: validateBlockData };
