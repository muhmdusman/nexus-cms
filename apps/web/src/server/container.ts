import "server-only";
import { getContainer } from "@nexus-cms/runtime";

/** The process-wide container (config, database, storage, queue, auth, ...). Server only. */
export const container = () => getContainer(process.env);
