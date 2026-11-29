import { JobWorker } from "@nexus-cms/core";
import { cleanupAbandonedUploads, createMediaProcessHandler, MEDIA_PROCESS_JOB } from "@nexus-cms/media";
import { ConfigError, createContainer, loadConfig } from "@nexus-cms/runtime";

/**
 * Background worker: processes uploaded media (validate, scan, Sharp) from the Postgres job queue.
 * Run several copies for throughput; claiming is safe across processes.
 *   node src/main.ts          run until stopped
 *   node src/main.ts --once   drain the queue, then exit (CI, cron)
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
  const { config, queue, mediaDeps, db, quarantine } = container;
  log({ level: "info", msg: "starting", storage: config.STORAGE_DRIVER, scanner: container.scanner.name, once });
  if (config.SCANNER_DRIVER === "noop") log({ level: "warn", msg: "malware scanning is DISABLED (SCANNER_DRIVER=noop): development only" });

  const worker = new JobWorker({
    queue,
    handlers: { [MEDIA_PROCESS_JOB]: createMediaProcessHandler({ ...mediaDeps, log: (e) => log({ ...e }) }) },
    log: (e) => log({ ...e }),
  });

  if (once) {
    let handled = 0;
    for (;;) {
      const n = await worker.runOnce();
      if (n === 0) break;
      handled += n;
    }
    log({ level: "info", msg: "queue drained", handled });
    await container.close();
    return;
  }

  worker.start(config.WORKER_POLL_MS);
  const sweep = async (): Promise<void> => {
    try {
      const n = await cleanupAbandonedUploads({ db, quarantine });
      if (n > 0) log({ level: "info", msg: "abandoned uploads cleaned", count: n });
    } catch (e) {
      log({ level: "error", msg: `cleanup failed: ${String(e)}` });
    }
  };
  const sweeper = setInterval(sweep, 10 * 60 * 1000);

  const shutdown = async (signal: string): Promise<void> => {
    log({ level: "info", msg: `received ${signal}, shutting down` });
    clearInterval(sweeper);
    await worker.stop();
    await container.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
