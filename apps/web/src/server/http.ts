import "server-only";
import type { SessionErrorCode } from "@nexus-cms/media";

/** HTTP status for each upload-session error code. */
export const UPLOAD_ERROR_STATUS: Record<SessionErrorCode, number> = {
  invalid_input: 400,
  forbidden: 403,
  not_found: 404,
  size_mismatch: 400,
  wrong_state: 409,
  not_uploaded: 409,
};
