export interface EnqueueRequest<P = unknown> {
  /** Handler name, e.g. "media.process". */
  name: string;
  payload: P;
  /** A second enqueue with the same key (while the first is not yet dead) is ignored. */
  idempotencyKey?: string;
  runAt?: Date;
  maxAttempts?: number;
}

export interface EnqueueResult {
  id: string;
  deduplicated: boolean;
}

export interface ClaimedJob<P = unknown> {
  id: string;
  name: string;
  payload: P;
  /** 1 on first delivery. */
  attempt: number;
  maxAttempts: number;
}

export interface FailOptions {
  /** Earliest time for the next delivery. Ignored when attempts are exhausted. */
  retryAt?: Date;
  /** The failure cannot succeed on retry (e.g. a rejected file). Moves the job straight to "dead". */
  permanent?: boolean;
}

/**
 * Queue port. At-least-once delivery: handlers must be idempotent.
 * Implementations: in-memory (tests), Postgres (default; FOR UPDATE SKIP LOCKED), SQS (optional).
 * An implementation moves a job to "dead" itself once `maxAttempts` deliveries have failed.
 */
export interface JobQueue {
  enqueue<P>(request: EnqueueRequest<P>): Promise<EnqueueResult>;
  /** Leases up to `limit` due jobs. A leased job not completed within `leaseMs` becomes claimable again. */
  claim(limit: number, leaseMs: number): Promise<ClaimedJob[]>;
  /**
   * Extends the lease of a job that is still running (heartbeat for long handlers such as video transcoding).
   * Returns false when the job is no longer leased by anyone (completed, failed, or its lease already expired).
   */
  extendLease(jobId: string, leaseMs: number): Promise<boolean>;
  complete(jobId: string): Promise<void>;
  fail(jobId: string, error: string, options?: FailOptions): Promise<void>;
}

export type JobHandler<P = unknown> = (job: ClaimedJob<P>) => Promise<void>;
