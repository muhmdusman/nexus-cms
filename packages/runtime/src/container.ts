import { join, resolve } from "node:path";
import { PgDatabase, PostgresAuthStore, PostgresJobQueue, PostgresRateLimiter } from "@nexus-cms/adapter-postgres";
import { OidcClient } from "@nexus-cms/adapter-oidc";
import { S3ObjectStorage } from "@nexus-cms/adapter-s3";
import { SmtpEmailSender } from "@nexus-cms/adapter-smtp";
import {
  ClamAvScanner,
  ConsoleEmailSender,
  LocalAssetDelivery,
  LocalAuthProvider,
  LocalFsStorage,
  MemoryCache,
  MemoryRateLimiter,
  NoopScanner,
  SecretBox,
  type RateLimiter,
  type AssetDelivery,
  type AuthProvider,
  type Cache,
  type Database,
  type EmailSender,
  type JobQueue,
  type MalwareScanner,
  type ObjectStorage,
} from "@nexus-cms/core";
import { DisabledVideoProcessor, FfmpegVideoProcessor, PostgresMediaRepository, type MediaDeps, type VideoProcessor } from "@nexus-cms/media";
import { loadConfig, type NexusConfig } from "./config.ts";

export interface Container {
  config: NexusConfig;
  db: Database;
  auth: LocalAuthProvider & AuthProvider;
  email: EmailSender;
  /** Private, unscanned uploads. */
  quarantine: ObjectStorage;
  /** Private processed output. */
  processed: ObjectStorage;
  queue: JobQueue;
  scanner: MalwareScanner;
  delivery: LocalAssetDelivery & AssetDelivery;
  cache: Cache;
  rateLimiter: RateLimiter;
  secrets: SecretBox;
  video: VideoProcessor;
  webhookPolicy: { allowInsecure: boolean };
  /** Null unless OpenID Connect sign-in is configured. */
  oidc: { client: OidcClient; displayName: string } | null;
  mediaDeps: MediaDeps;
  /** Upload limits for the web app's upload sessions. */
  uploadLimits: { maxBytes: number; maxVideoBytes: number; maxDocumentBytes: number; videoEnabled: boolean };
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
  const email: EmailSender =
    config.EMAIL_DRIVER === "smtp" ? new SmtpEmailSender({ url: config.SMTP_URL!, from: config.EMAIL_FROM }) : new ConsoleEmailSender();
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
      ? new ClamAvScanner({
          host: config.CLAMAV_HOST,
          port: config.CLAMAV_PORT,
          maxBytes: Math.max(config.MAX_UPLOAD_BYTES, config.MAX_VIDEO_UPLOAD_BYTES, config.MAX_DOCUMENT_UPLOAD_BYTES),
        })
      : new NoopScanner({ iUnderstandThisDoesNotScan: true }, { NODE_ENV: config.NEXUS_ENV });
  const delivery = new LocalAssetDelivery({ publicBaseUrl: config.NEXUS_APP_URL, signingSecret: config.NEXUS_SIGNING_SECRET });
  const video: VideoProcessor =
    config.VIDEO_DRIVER === "ffmpeg"
      ? new FfmpegVideoProcessor({ ffmpegPath: config.FFMPEG_PATH, ffprobePath: config.FFPROBE_PATH })
      : new DisabledVideoProcessor();
  const oidc =
    config.OIDC_ISSUER && config.OIDC_CLIENT_ID && config.OIDC_CLIENT_SECRET
      ? {
          client: new OidcClient({
            issuer: config.OIDC_ISSUER,
            clientId: config.OIDC_CLIENT_ID,
            clientSecret: config.OIDC_CLIENT_SECRET,
            redirectUri: `${config.NEXUS_APP_URL.replace(/\/$/, "")}/auth/oidc/callback`,
          }),
          displayName: config.OIDC_DISPLAY_NAME,
        }
      : null;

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
    rateLimiter: config.RATE_LIMIT_DRIVER === "postgres" ? new PostgresRateLimiter({ db }) : new MemoryRateLimiter(),
    secrets: new SecretBox(config.NEXUS_SECRETS_KEY),
    video,
    webhookPolicy: { allowInsecure: config.WEBHOOK_ALLOW_INSECURE },
    oidc,
    uploadLimits: {
      maxBytes: config.MAX_UPLOAD_BYTES,
      maxVideoBytes: config.MAX_VIDEO_UPLOAD_BYTES,
      maxDocumentBytes: config.MAX_DOCUMENT_UPLOAD_BYTES,
      videoEnabled: config.VIDEO_DRIVER !== "disabled",
    },
    mediaDeps: {
      quarantine,
      processed,
      scanner,
      video,
      repo: new PostgresMediaRepository({ db }),
      policy: {
        maxBytes: config.MAX_UPLOAD_BYTES,
        maxVideoBytes: config.MAX_VIDEO_UPLOAD_BYTES,
        maxDocumentBytes: config.MAX_DOCUMENT_UPLOAD_BYTES,
        maxVideoSeconds: config.MAX_VIDEO_SECONDS,
      },
    },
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
