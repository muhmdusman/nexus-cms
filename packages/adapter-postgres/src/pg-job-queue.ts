import type { ClaimedJob, Database, EnqueueRequest, EnqueueResult, FailOptions, JobQueue } from "@nexus-cms/core";

export interface PgJobQueueOptions {
  db: Database;
  /** Injectable clock for tests. All time comparisons use this, not the database clock. */
  now?: () => Date;
}

/**
 * Durable JobQueue in PostgreSQL (public.background_jobs). Multiple workers are safe:
 * claiming uses FOR UPDATE SKIP LOCKED. Delivery is at-least-once.
 */
export class PostgresJobQueue implements JobQueue {
  readonly #db: Database;
  readonly #now: () => Date;

  constructor(options: PgJobQueueOptions) {
    this.#db = options.db;
    this.#now = options.now ?? (() => new Date());
  }

  enqueue<P>(request: EnqueueRequest<P>): Promise<EnqueueResult> {
    const payload = JSON.stringify(request.payload ?? null);
    const runAt = request.runAt ?? this.#now();
    const maxAttempts = request.maxAttempts ?? 5;
    return this.#db.asService(async (tx) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const inserted = await tx.query<{ id: string }>(
          `insert into public.background_jobs (kind, payload, idempotency_key, run_at, max_attempts)
           values ($1, $2::jsonb, $3, $4, $5)
           on conflict (idempotency_key) where idempotency_key is not null and status <> 'dead' do nothing
           returning id`,
          [request.name, payload, request.idempotencyKey ?? null, runAt, maxAttempts],
        );
        const row = inserted.rows[0];
        if (row) return { id: row.id, deduplicated: false };
        const existing = await tx.query<{ id: string }>(`select id from public.background_jobs where idempotency_key = $1 and status <> 'dead' limit 1`, [
          request.idempotencyKey,
        ]);
        const dup = existing.rows[0];
        if (dup) return { id: dup.id, deduplicated: true };
        // The conflicting job died between the two statements; try inserting again.
      }
      throw new Error("could not enqueue job after repeated conflicts");
    });
  }

  claim(limit: number, leaseMs: number): Promise<ClaimedJob[]> {
    const now = this.#now();
    const leaseUntil = new Date(now.getTime() + leaseMs);
    return this.#db.asService(async (tx) => {
      // A lease that expired with no attempts left means the job can never succeed: retire it.
      await tx.query(
        `update public.background_jobs
            set status = 'dead', last_error = 'lease expired', lease_until = null
          where status = 'running' and lease_until <= $1 and attempts >= max_attempts`,
        [now],
      );
      const res = await tx.query<{ id: string; kind: string; payload: unknown; attempts: number; max_attempts: number }>(
        `with due as (
           select id from public.background_jobs
            where (status = 'queued' and run_at <= $1) or (status = 'running' and lease_until <= $1)
            order by run_at, created_at
            for update skip locked
            limit $2)
         update public.background_jobs j
            set status = 'running', attempts = j.attempts + 1, lease_until = $3
           from due
          where j.id = due.id
        returning j.id, j.kind, j.payload, j.attempts, j.max_attempts`,
        [now, limit, leaseUntil],
      );
      return res.rows.map((r) => ({ id: r.id, name: r.kind, payload: r.payload, attempt: r.attempts, maxAttempts: r.max_attempts }));
    });
  }

  async extendLease(jobId: string, leaseMs: number): Promise<boolean> {
    const now = this.#now();
    const r = await this.#db.asService((tx) =>
      tx.query(`update public.background_jobs set lease_until = $3 where id = $1 and status = 'running' and lease_until > $2`, [
        jobId,
        now,
        new Date(now.getTime() + leaseMs),
      ]),
    );
    return r.rowCount === 1;
  }

  async complete(jobId: string): Promise<void> {
    await this.#db.asService((tx) =>
      tx.query(`update public.background_jobs set status = 'succeeded', lease_until = null where id = $1 and status = 'running'`, [jobId]),
    );
  }

  async fail(jobId: string, error: string, options: FailOptions = {}): Promise<void> {
    const retryAt = options.retryAt ?? this.#now();
    await this.#db.asService((tx) =>
      tx.query(
        `update public.background_jobs
            set last_error = $2,
                lease_until = null,
                status = case when $3::boolean or attempts >= max_attempts then 'dead'::public.job_status else 'queued'::public.job_status end,
                run_at = case when $3::boolean or attempts >= max_attempts then run_at else $4 end
          where id = $1 and status = 'running'`,
        [jobId, error, options.permanent === true, retryAt],
      ),
    );
  }
}
