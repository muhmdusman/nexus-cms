import type { JobHandler, JobQueue } from "./ports/queue.ts";

/** Throw from a handler when retrying cannot help. The job goes straight to "dead". */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}

export interface JobWorkerOptions {
  queue: JobQueue;
  handlers: Record<string, JobHandler>;
  leaseMs?: number;
  batchSize?: number;
  /** Delay before retry for the given attempt number (1-based). */
  backoffMs?: (attempt: number) => number;
  now?: () => Date;
  log?: (event: { level: "info" | "error"; msg: string; jobId?: string; name?: string; attempt?: number }) => void;
}

/** Provider-independent worker loop over any JobQueue. */
export class JobWorker {
  readonly #o: Required<Omit<JobWorkerOptions, "log">> & { log: NonNullable<JobWorkerOptions["log"]> };
  #timer: NodeJS.Timeout | undefined;
  #running: Promise<unknown> = Promise.resolve();
  #stopped = true;

  constructor(options: JobWorkerOptions) {
    this.#o = {
      leaseMs: 60_000,
      batchSize: 10,
      backoffMs: (attempt) => Math.min(2 ** attempt * 1000, 5 * 60_000),
      now: () => new Date(),
      log: () => {},
      ...options,
    };
  }

  /** Claims and processes one batch. Returns the number of jobs handled (success or failure). */
  async runOnce(): Promise<number> {
    const jobs = await this.#o.queue.claim(this.#o.batchSize, this.#o.leaseMs);
    if (jobs.length === 0) return 0;
    // Heartbeat: keep every not-yet-finished job of this batch leased while handlers run (a video transcode can
    // take longer than one lease; jobs later in the batch wait for earlier ones).
    const pending = new Set(jobs.map((j) => j.id));
    const heartbeat = setInterval(
      () => {
        for (const id of pending) void this.#o.queue.extendLease(id, this.#o.leaseMs).catch(() => {});
      },
      Math.max(250, Math.floor(this.#o.leaseMs / 3)),
    );
    heartbeat.unref?.();
    try {
      await this.#runBatch(jobs, pending);
    } finally {
      clearInterval(heartbeat);
    }
    return jobs.length;
  }

  async #runBatch(jobs: Awaited<ReturnType<JobQueue["claim"]>>, pending: Set<string>): Promise<void> {
    for (const job of jobs) {
      const handler = this.#o.handlers[job.name];
      try {
        if (!handler) throw new PermanentJobError(`No handler registered for "${job.name}"`);
        await handler(job);
        await this.#o.queue.complete(job.id);
        this.#o.log({ level: "info", msg: "job completed", jobId: job.id, name: job.name, attempt: job.attempt });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        const permanent = e instanceof PermanentJobError;
        await this.#o.queue.fail(job.id, message, {
          permanent,
          retryAt: new Date(this.#o.now().getTime() + this.#o.backoffMs(job.attempt)),
        });
        this.#o.log({ level: "error", msg: `job failed: ${message}`, jobId: job.id, name: job.name, attempt: job.attempt });
      } finally {
        pending.delete(job.id);
      }
    }
  }

  start(pollMs = 1000): void {
    if (!this.#stopped) return;
    this.#stopped = false;
    const tick = (): void => {
      this.#running = this.runOnce()
        .catch((e: unknown) => this.#o.log({ level: "error", msg: `worker loop error: ${String(e)}` }))
        .finally(() => {
          if (!this.#stopped) this.#timer = setTimeout(tick, pollMs);
        });
    };
    tick();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#timer) clearTimeout(this.#timer);
    await this.#running;
  }
}
