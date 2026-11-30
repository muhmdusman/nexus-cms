import { randomUUID } from "node:crypto";
import type { ClaimedJob, EnqueueRequest, EnqueueResult, FailOptions, JobQueue } from "../ports/queue.ts";

type State = "queued" | "leased" | "done" | "dead";

interface Job {
  id: string;
  name: string;
  payload: unknown;
  idempotencyKey?: string;
  runAt: Date;
  maxAttempts: number;
  attempts: number;
  state: State;
  leaseUntil?: Date;
  lastError?: string;
}

/** In-memory JobQueue for tests and single-process use. Not durable. */
export class MemoryJobQueue implements JobQueue {
  readonly #jobs = new Map<string, Job>();
  readonly #now: () => Date;

  constructor(options: { now?: () => Date } = {}) {
    this.#now = options.now ?? (() => new Date());
  }

  async enqueue<P>(request: EnqueueRequest<P>): Promise<EnqueueResult> {
    if (request.idempotencyKey !== undefined) {
      for (const job of this.#jobs.values()) {
        if (job.idempotencyKey === request.idempotencyKey && job.state !== "dead") {
          return { id: job.id, deduplicated: true };
        }
      }
    }
    const job: Job = {
      id: randomUUID(),
      name: request.name,
      payload: structuredClone(request.payload),
      runAt: request.runAt ?? this.#now(),
      maxAttempts: request.maxAttempts ?? 5,
      attempts: 0,
      state: "queued",
      ...(request.idempotencyKey !== undefined ? { idempotencyKey: request.idempotencyKey } : {}),
    };
    this.#jobs.set(job.id, job);
    return { id: job.id, deduplicated: false };
  }

  async claim(limit: number, leaseMs: number): Promise<ClaimedJob[]> {
    const now = this.#now();
    const claimed: ClaimedJob[] = [];
    for (const job of this.#jobs.values()) {
      if (claimed.length >= limit) break;
      if (job.state === "leased" && job.leaseUntil && job.leaseUntil <= now) {
        // The lease expired without completion: that delivery counts as a failed attempt.
        if (job.attempts >= job.maxAttempts) {
          job.state = "dead";
          job.lastError = "lease expired";
          continue;
        }
        job.state = "queued";
      }
      if (job.state !== "queued" || job.runAt > now) continue;
      job.state = "leased";
      job.attempts += 1;
      job.leaseUntil = new Date(now.getTime() + leaseMs);
      claimed.push({
        id: job.id,
        name: job.name,
        payload: structuredClone(job.payload),
        attempt: job.attempts,
        maxAttempts: job.maxAttempts,
      });
    }
    return claimed;
  }

  async extendLease(jobId: string, leaseMs: number): Promise<boolean> {
    const job = this.#jobs.get(jobId);
    const now = this.#now();
    if (!job || job.state !== "leased" || !job.leaseUntil || job.leaseUntil <= now) return false;
    job.leaseUntil = new Date(now.getTime() + leaseMs);
    return true;
  }

  async complete(jobId: string): Promise<void> {
    const job = this.#require(jobId);
    if (job.state !== "leased") return; // late ack after lease loss or duplicate ack
    job.state = "done";
    delete job.leaseUntil;
  }

  async fail(jobId: string, error: string, options: FailOptions = {}): Promise<void> {
    const job = this.#require(jobId);
    if (job.state !== "leased") return;
    job.lastError = error;
    delete job.leaseUntil;
    if (options.permanent || job.attempts >= job.maxAttempts) {
      job.state = "dead";
      return;
    }
    job.state = "queued";
    job.runAt = options.retryAt ?? this.#now();
  }

  /** Test helper. */
  inspect(jobId: string): { state: State; attempts: number; lastError?: string } {
    const j = this.#require(jobId);
    return { state: j.state, attempts: j.attempts, ...(j.lastError !== undefined ? { lastError: j.lastError } : {}) };
  }

  #require(id: string): Job {
    const job = this.#jobs.get(id);
    if (!job) throw new Error(`Unknown job: ${id}`);
    return job;
  }
}
