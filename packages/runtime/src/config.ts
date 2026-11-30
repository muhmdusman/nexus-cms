import { z } from "zod";

const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /**
   * Deployment tier. Production rules (no example secrets, no scanner bypass, https, verified email) apply when
   * this is "production". Defaults to "production" whenever NODE_ENV=production, so a normal deployment is
   * protected without any extra setting. Set NEXUS_ENV=development explicitly to run a production build against
   * local development services (CI end-to-end tests, evaluating on a laptop).
   */
  NEXUS_ENV: z.enum(["development", "production"]).optional(),
  NEXUS_APP_URL: z.string().url(),
  NEXUS_SIGNING_SECRET: z.string().min(32, "NEXUS_SIGNING_SECRET must be at least 32 characters (openssl rand -hex 32)"),
  NEXUS_SECRETS_KEY: z.string().regex(/^[0-9a-f]{64}$/i, "NEXUS_SECRETS_KEY must be 64 hex characters (openssl rand -hex 32)"),
  DATABASE_URL: z.string().min(1),

  AUTH_DRIVER: z.enum(["local"]).default("local"),
  /** Require a verified email before sign-in. Default true. Local development turns it off because console email only prints links. */
  AUTH_REQUIRE_EMAIL_VERIFICATION: bool.default(true),

  STORAGE_DRIVER: z.enum(["s3", "local-fs"]).default("s3"),
  LOCAL_STORAGE_DIR: z.string().default(".local-data/storage"),
  S3_ENDPOINT: z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
  /** Origin browsers use to reach S3 when it differs from S3_ENDPOINT (e.g. Docker-internal hostnames). */
  S3_PUBLIC_ENDPOINT: z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
  S3_REGION: z.string().default("us-east-1"),
  S3_FORCE_PATH_STYLE: bool.default(false),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_QUARANTINE_BUCKET: z.string().default("nexus-quarantine"),
  S3_PROCESSED_BUCKET: z.string().default("nexus-processed"),

  QUEUE_DRIVER: z.enum(["postgres"]).default("postgres"),
  WORKER_POLL_MS: z.coerce.number().int().min(100).max(60_000).default(1000),

  SCANNER_DRIVER: z.enum(["noop", "clamav"]).default("noop"),
  CLAMAV_HOST: z.string().default("127.0.0.1"),
  CLAMAV_PORT: z.coerce.number().int().default(3310),

  EMAIL_DRIVER: z.enum(["console", "smtp"]).default("console"),
  SMTP_URL: z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
  EMAIL_FROM: z.string().default("NEXUS CMS <no-reply@localhost>"),
  DELIVERY_DRIVER: z.enum(["local"]).default("local"),
  CACHE_DRIVER: z.enum(["memory"]).default("memory"),

  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(25 * 1024 * 1024),
  MAX_VIDEO_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(200 * 1024 * 1024),
  MAX_DOCUMENT_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(25 * 1024 * 1024),
  MAX_VIDEO_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(4 * 3600)
    .default(15 * 60),

  /** ffmpeg = local transcoding (default), disabled = refuse video uploads. */
  VIDEO_DRIVER: z.enum(["ffmpeg", "disabled"]).default("ffmpeg"),
  FFMPEG_PATH: z.string().default("ffmpeg"),
  FFPROBE_PATH: z.string().default("ffprobe"),

  RATE_LIMIT_DRIVER: z.enum(["postgres", "memory"]).default("postgres"),

  /** Webhooks may target http:// and private addresses. Development and tests only; refused in production. */
  WEBHOOK_ALLOW_INSECURE: bool.default(false),

  /** Optional OpenID Connect sign-in (Google, Microsoft, Keycloak, ...). Enabled when all three are set. */
  OIDC_ISSUER: z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
  OIDC_CLIENT_ID: z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
  OIDC_CLIENT_SECRET: z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v)),
  OIDC_DISPLAY_NAME: z.string().max(40).default("single sign-on"),
});

export type NexusConfig = Omit<z.infer<typeof schema>, "NEXUS_ENV"> & { NEXUS_ENV: "development" | "production" };

/** Values shipped in `.env.example`. They are public, so a production deployment must replace them. */
const PLACEHOLDER_CHECKS: Array<[keyof NexusConfig, (v: string) => boolean, string]> = [
  ["NEXUS_SIGNING_SECRET", (v) => v.includes("dev-only"), "NEXUS_SIGNING_SECRET is the example value"],
  ["NEXUS_SECRETS_KEY", (v) => /^0+$/.test(v), "NEXUS_SECRETS_KEY is all zeros"],
  ["DATABASE_URL", (v) => v.includes("nexus_dev_password"), "DATABASE_URL uses the example password"],
  ["S3_SECRET_ACCESS_KEY", (v) => v === "nexusdev-secret-key", "S3_SECRET_ACCESS_KEY is the example value"],
];

export class ConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid NEXUS configuration:\n - ${problems.join("\n - ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

export function loadConfig(env: Record<string, string | undefined>): NexusConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  const cfg: NexusConfig = { ...parsed.data, NEXUS_ENV: parsed.data.NEXUS_ENV ?? (parsed.data.NODE_ENV === "production" ? "production" : "development") };
  const problems: string[] = [];

  if (cfg.STORAGE_DRIVER === "s3" && (!cfg.S3_ACCESS_KEY_ID || !cfg.S3_SECRET_ACCESS_KEY)) {
    problems.push("S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required when STORAGE_DRIVER=s3");
  }
  if (cfg.EMAIL_DRIVER === "smtp" && !cfg.SMTP_URL) problems.push("SMTP_URL is required when EMAIL_DRIVER=smtp");
  const oidcSet = [cfg.OIDC_ISSUER, cfg.OIDC_CLIENT_ID, cfg.OIDC_CLIENT_SECRET].filter(Boolean).length;
  if (oidcSet > 0 && oidcSet < 3) problems.push("Set all of OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET to enable single sign-on, or none");
  if (cfg.NEXUS_ENV === "production") {
    if (cfg.EMAIL_DRIVER === "console")
      problems.push("EMAIL_DRIVER=console only prints emails to the log; production needs smtp so people receive verification and invitation links");
    for (const [key, isPlaceholder, message] of PLACEHOLDER_CHECKS) {
      const v = cfg[key];
      if (typeof v === "string" && isPlaceholder(v)) problems.push(`${message}; generate your own for production`);
    }
    if (cfg.SCANNER_DRIVER === "noop") problems.push("SCANNER_DRIVER=noop scans nothing and is not allowed in production; use clamav");
    if (cfg.STORAGE_DRIVER === "local-fs") problems.push("STORAGE_DRIVER=local-fs is for development; use an S3-compatible store in production");
    if (!cfg.AUTH_REQUIRE_EMAIL_VERIFICATION) problems.push("AUTH_REQUIRE_EMAIL_VERIFICATION=false is for development; production must verify email addresses");
    if (cfg.WEBHOOK_ALLOW_INSECURE) problems.push("WEBHOOK_ALLOW_INSECURE=true lets webhooks reach internal addresses; not allowed in production");
    if (!cfg.NEXUS_APP_URL.startsWith("https://")) problems.push("NEXUS_APP_URL must use https in production");
  }
  if (problems.length > 0) throw new ConfigError(problems);
  return cfg;
}
