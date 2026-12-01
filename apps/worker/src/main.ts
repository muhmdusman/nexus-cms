import { PostgresRateLimiter } from "@nexus-cms/adapter-postgres";
import { createWebhookDeliveryHandler, emitEvent, runDueSchedules, WEBHOOK_JOB } from "@nexus-cms/content";
import { JobWorker } from "@nexus-cms/core";
import { cleanupAbandonedUploads, cleanupOrphanedFiles, createMediaProcessHandler, FfmpegVideoProcessor, MEDIA_PROCESS_JOB } from "@nexus-cms/media";
import { ConfigError, createContainer, loadConfig } from "@nexus-cms/runtime";

/**
 * Background worker:
 *  - media.process: validate, scan and process uploads (images with Sharp, videos with ffmpeg, PDFs)
 *  - webhook.deliver: signed webhook deliveries with retries
 *  - scheduled publishing and unpublishing (every 20 seconds)
 *  - maintenance: abandoned uploads, expired rate-limit buckets, orphaned files
 * Run several copies for throughput; job claiming and schedules are safe across processes.
 *   node src/main.ts          run until stopped
 *   node src/main.ts --once   drain the queue and run due schedules once, then exit (CI, cron)
 */
type LogEvent = { level: string; msg: string; [k: string]: unknown };
const log = (e: LogEvent): void => console.log(JSON.stringify({ time: new Date().toISOString(), service: "nexus-worker", ...e }));

async function main(): Promise<void> {
  let container;
  try {
    container = createContainer(loadConfig(process.env));
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      process.exit(2);
    }
    throw e;
  }
  const once = process.argv.includes("--once");
  const c = container;
  const { config, queue, db, quarantine, processed } = c;
  log({ level: "info", msg: "starting", storage: config.STORAGE_DRIVER, scanner: c.scanner.name, video: c.video.name, once });
  if (config.SCANNER_DRIVER === "noop") log({ level: "warn", msg: "malware scanning is DISABLED (SCANNER_DRIVER=noop): development only" });
  if (c.video instanceof FfmpegVideoProcessor && !(await c.video.available())) {
    log({ level: "warn", msg: `ffmpeg not found (${config.FFMPEG_PATH}); video uploads will be rejected. Install ffmpeg or set VIDEO_DRIVER=disabled.` });
  }

  // Block data was validated against the block registry when it was saved; publishing re-checks its shape.
  const worker = new JobWorker({
    queue,
    handlers: {
      [MEDIA_PROCESS_JOB]: createMediaProcessHandler(
        { ...c.mediaDeps, log: (e) => log({ ...e }) },
        { onReady: async ({ assetId, siteId, kind }) => void (await emitEvent({ db, queue }, { siteId, event: "media.ready", data: { assetId, kind } })) },
      ),
      [WEBHOOK_JOB]: createWebhookDeliveryHandler({ db, secrets: c.secrets, policy: c.webhookPolicy }),
    },
    log: (e) => log({ ...e }),
  });

  const runSchedules = async (): Promise<void> => {
    const results = await runDueSchedules(db);
    for (const r of results) {
      log({
        level: r.outcome === "done" ? "info" : "warn",
        msg: `scheduled ${r.action} ${r.outcome}`,
        entryId: r.entryId,
        ...(r.error ? { error: r.error } : {}),
      });
      if (r.outcome !== "done") continue;
      const site = await db.asService((tx) =>
        tx.query<{ site_id: string; path: string | null }>(
          `select e.site_id, v.path from public.content_entries e left join public.content_versions v on v.id = e.published_version_id where e.id = $1`,
          [r.entryId],
        ),
      );
      const row = site.rows[0];
      if (row)
        await emitEvent(
          { db, queue },
          {
            siteId: row.site_id,
            event: r.action === "publish" ? "entry.published" : "entry.unpublished",
            data: { entryId: r.entryId, path: row.path, scheduled: true },
          },
        );
    }
  };

  if (once) {
    await runSchedules();
    let handled = 0;
    for (;;) {
      const n = await worker.runOnce();
      if (n === 0) break;
      handled += n;
    }
    log({ level: "info", msg: "queue drained", handled });
    await c.close();
    return;
  }

  worker.start(config.WORKER_POLL_MS);
  const guard = (name: string, fn: () => Promise<unknown>) => async () => {
    try {
      await fn();
    } catch (e) {
      log({ level: "error", msg: `${name} failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const timers = [
    setInterval(guard("schedules", runSchedules), 20_000),
    setInterval(
      guard("upload cleanup", async () => {
        const n = await cleanupAbandonedUploads({ db, quarantine });
        if (n > 0) log({ level: "info", msg: "abandoned uploads cleaned", count: n });
      }),
      10 * 60_000,
    ),
    setInterval(
      guard("rate limit sweep", async () => {
        if (c.rateLimiter instanceof PostgresRateLimiter) await c.rateLimiter.sweep();
      }),
      15 * 60_000,
    ),
    setInterval(
      guard("orphan cleanup", async () => {
        const n = await cleanupOrphanedFiles({ db, processed });
        if (n > 0) log({ level: "info", msg: "orphaned files removed", count: n });
      }),
      6 * 3600_000,
    ),
  ];
  void guard("schedules", runSchedules)();

  const shutdown = async (signal: string): Promise<void> => {
    log({ level: "info", msg: `received ${signal}, shutting down` });
    timers.forEach(clearInterval);
    await worker.stop();
    await c.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
