import { join, resolve } from "node:path";
import { PgDatabase, PostgresAuthStore, PostgresJobQueue } from "@nexus-cms/adapter-postgres";
import { S3ObjectStorage } from "@nexus-cms/adapter-s3";
import { SmtpEmailSender } from "@nexus-cms/adapter-smtp";
import {
  ClamAvScanner,
  ConsoleEmailSender,
  LocalAssetDelivery,
  LocalAuthProvider,
  LocalFsStorage,
  MemoryCache,
  NoopScanner,
  type AssetDelivery,
  type AuthProvider,
  type Cache,
  type Database,
  type EmailSender,
  type JobQueue,
  type MalwareScanner,
  type ObjectStorage,
} from "@nexus-cms/core";
import { PostgresMediaRepository, type MediaDeps } from "@nexus-cms/media";
import { loadConfig, type NexusConfig } from "./config.ts";

export interface Container {
  config: NexusConfig;
  db: Database;
  auth: AuthProvider;
  email: EmailSender;
  /** Private, unscanned uploads. */
  quarantine: ObjectStorage;
  /** Private processed output. */
  processed: ObjectStorage;
  queue: JobQueue;
  scanner: MalwareScanner;
  delivery: LocalAssetDelivery & AssetDelivery;
  cache: Cache;
  mediaDeps: MediaDeps;
  /** Set only for STORAGE_DRIVER=local-fs: the web app exposes its signed upload endpoint. */
  localUploads: LocalFsStorage | null;
  close(): Promise<void>;
}

/**
 * The composition root: the only place that names concrete adapters. Everything else depends on ports.
 * Adapters are chosen from configuration, so switching providers never touches business logic.
 */
export function createContainer(config: NexusConfig): Container {
  const db = new PgDatabase({ connectionString: config.DATABASE_URL, max: 10 });
  const email: EmailSender = config.EMAIL_DRIVER === "smtp" ? new SmtpEmailSender({ url: config.SMTP_URL!, from: config.EMAIL_FROM }) : new ConsoleEmailSender();
  const auth = new LocalAuthProvider({
    store: new PostgresAuthStore({ db }),
    email,
    appBaseUrl: config.NEXUS_APP_URL,
    requireVerifiedEmail: config.AUTH_REQUIRE_EMAIL_VERIFICATION,
  });

  let quarantine: ObjectStorage;
  let processed: ObjectStorage;
  let localUploads: LocalFsStorage | null = null;
  if (config.STORAGE_DRIVER === "s3") {
    const base = {
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT,
      publicEndpoint: config.S3_PUBLIC_ENDPOINT,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: config.S3_ACCESS_KEY_ID!, secretAccessKey: config.S3_SECRET_ACCESS_KEY! },
    };
    quarantine = new S3ObjectStorage({ ...base, bucket: config.S3_QUARANTINE_BUCKET });
    processed = new S3ObjectStorage({ ...base, bucket: config.S3_PROCESSED_BUCKET });
  } else {
    const root = resolve(config.LOCAL_STORAGE_DIR);
    const common = { publicBaseUrl: config.NEXUS_APP_URL, signingSecret: config.NEXUS_SIGNING_SECRET };
    localUploads = new LocalFsStorage({ ...common, rootDir: join(root, "quarantine") });
    quarantine = localUploads;
    processed = new LocalFsStorage({ ...common, rootDir: join(root, "processed") });
  }

  const queue = new PostgresJobQueue({ db });
  const scanner: MalwareScanner =
    config.SCANNER_DRIVER === "clamav"
      ? new ClamAvScanner({ host: config.CLAMAV_HOST, port: config.CLAMAV_PORT, maxBytes: config.MAX_UPLOAD_BYTES })
      : new NoopScanner({ iUnderstandThisDoesNotScan: true }, { NODE_ENV: config.NEXUS_ENV });
  const delivery = new LocalAssetDelivery({ publicBaseUrl: config.NEXUS_APP_URL, signingSecret: config.NEXUS_SIGNING_SECRET });

  return {
    config,
    db,
    auth,
    email,
    quarantine,
    processed,
    queue,
    scanner,
    delivery,
    cache: new MemoryCache(),
    mediaDeps: { quarantine, processed, scanner, repo: new PostgresMediaRepository({ db }), policy: { maxBytes: config.MAX_UPLOAD_BYTES } },
    localUploads,
    close: () => db.close(),
  };
}

const KEY = Symbol.for("nexus.container");

/** One container per process (survives hot reloads in development). */
export function getContainer(env: Record<string, string | undefined> = process.env): Container {
  const g = globalThis as unknown as Record<symbol, Container | undefined>;
  return (g[KEY] ??= createContainer(loadConfig(env)));
}
