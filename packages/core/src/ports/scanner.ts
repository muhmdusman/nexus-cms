export type ScanVerdict =
  | { status: "clean" }
  | { status: "infected"; signature: string }
  /** The scanner could not decide (unreachable, timeout, size limit). Callers MUST treat as not clean. */
  | { status: "error"; reason: string };

export interface ScanInput {
  filename: string;
  bytes: Uint8Array;
}

/**
 * Malware scanner port. Contract: only `{ status: "clean" }` allows an upload to proceed.
 * `error` is never a pass. Implementations: Noop (dev only), ClamAV (clamd), GuardDuty (AWS, optional).
 */
export interface MalwareScanner {
  readonly name: string;
  scan(input: ScanInput): Promise<ScanVerdict>;
}
