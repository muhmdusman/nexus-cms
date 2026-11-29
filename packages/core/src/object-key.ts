/** Object keys are untrusted input in several flows. Every storage adapter must call this first. */
const MAX_KEY_LENGTH = 1024;

export class InvalidObjectKeyError extends Error {
  constructor(key: string, reason: string) {
    super(`Invalid object key (${reason}): ${JSON.stringify(key.slice(0, 80))}`);
    this.name = "InvalidObjectKeyError";
  }
}

export function assertSafeKey(key: string): void {
  if (typeof key !== "string" || key.length === 0) throw new InvalidObjectKeyError(String(key), "empty");
  if (key.length > MAX_KEY_LENGTH) throw new InvalidObjectKeyError(key, "too long");
  if (key.includes("\0")) throw new InvalidObjectKeyError(key, "NUL byte");
  if (key.includes("\\")) throw new InvalidObjectKeyError(key, "backslash");
  if (key.startsWith("/")) throw new InvalidObjectKeyError(key, "absolute");
  for (const part of key.split("/")) {
    if (part === "" || part === "." || part === "..") throw new InvalidObjectKeyError(key, "empty or dot segment");
  }
}

/** Key prefixes. `quarantine/` content is unscanned and must never be publicly deliverable. */
export const QUARANTINE_PREFIX = "quarantine/";
export const PROCESSED_PREFIX = "processed/";
