import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConfigError, loadConfig } from "../src/index.ts";

const dev = {
  NEXUS_APP_URL: "http://localhost:3000",
  NEXUS_SIGNING_SECRET: "dev-only-signing-secret-change-me-0123456789",
  NEXUS_SECRETS_KEY: "0".repeat(64),
  DATABASE_URL: "postgresql://nexus:nexus_dev_password@127.0.0.1:54322/nexus",
  S3_ENDPOINT: "http://127.0.0.1:8333",
  S3_FORCE_PATH_STYLE: "true",
  S3_ACCESS_KEY_ID: "nexusdev",
  S3_SECRET_ACCESS_KEY: "nexusdev-secret-key",
};
const prod = {
  ...dev,
  NODE_ENV: "production",
  NEXUS_APP_URL: "https://cms.example.com",
  NEXUS_SIGNING_SECRET: "a".repeat(64),
  NEXUS_SECRETS_KEY: "ab".repeat(32),
  DATABASE_URL: "postgresql://nexus:s3cret@db.internal:5432/nexus",
  S3_SECRET_ACCESS_KEY: "a-real-secret",
  SCANNER_DRIVER: "clamav",
  AUTH_REQUIRE_EMAIL_VERIFICATION: "true",
  EMAIL_DRIVER: "smtp",
  SMTP_URL: "smtps://user:pass@smtp.example.com:465",
};
const problems = (env: Record<string, string>) => {
  try {
    loadConfig(env);
  } catch (e) {
    assert.ok(e instanceof ConfigError, String(e));
    return e.problems.join("\n");
  }
  return "";
};

describe("loadConfig", () => {
  it("accepts the shipped development defaults and applies defaults", () => {
    const c = loadConfig(dev);
    assert.equal(c.NODE_ENV, "development");
    assert.equal(c.STORAGE_DRIVER, "s3");
    assert.equal(c.S3_FORCE_PATH_STYLE, true);
    assert.equal(c.SCANNER_DRIVER, "noop");
    assert.equal(c.AUTH_REQUIRE_EMAIL_VERIFICATION, true, "verification is on unless explicitly disabled");
    assert.equal(c.WORKER_POLL_MS, 1000);
    assert.equal(c.S3_PUBLIC_ENDPOINT, undefined);
  });

  it("reports every missing or malformed required value", () => {
    const p = problems({});
    for (const key of ["NEXUS_APP_URL", "NEXUS_SIGNING_SECRET", "NEXUS_SECRETS_KEY", "DATABASE_URL"]) assert.match(p, new RegExp(key));
    assert.match(problems({ ...dev, NEXUS_SIGNING_SECRET: "short" }), /at least 32/);
    assert.match(problems({ ...dev, NEXUS_SECRETS_KEY: "xyz" }), /64 hex/);
  });

  it("requires S3 credentials for the s3 driver but not for local-fs", () => {
    const { S3_ACCESS_KEY_ID: _a, S3_SECRET_ACCESS_KEY: _b, ...noCreds } = dev;
    assert.match(problems(noCreds), /S3_ACCESS_KEY_ID/);
    loadConfig({ ...noCreds, STORAGE_DRIVER: "local-fs" });
  });

  it("accepts a properly configured production environment", () => {
    assert.equal(problems(prod), "");
  });

  it("refuses every public placeholder in production", () => {
    assert.match(problems({ ...prod, NEXUS_SIGNING_SECRET: dev.NEXUS_SIGNING_SECRET }), /SIGNING_SECRET is the example/);
    assert.match(problems({ ...prod, NEXUS_SECRETS_KEY: "0".repeat(64) }), /all zeros/);
    assert.match(problems({ ...prod, DATABASE_URL: dev.DATABASE_URL }), /example password/);
    assert.match(problems({ ...prod, S3_SECRET_ACCESS_KEY: "nexusdev-secret-key" }), /S3_SECRET_ACCESS_KEY is the example/);
  });

  it("derives the tier from NODE_ENV, and NEXUS_ENV=development explicitly relaxes production rules", () => {
    assert.equal(loadConfig(dev).NEXUS_ENV, "development");
    assert.equal(loadConfig(prod).NEXUS_ENV, "production");
    // A production build run against local services (CI, evaluation): placeholders allowed only when asked for.
    const relaxed = loadConfig({ ...dev, NODE_ENV: "production", NEXUS_ENV: "development" });
    assert.equal(relaxed.NEXUS_ENV, "development");
    assert.match(problems({ ...dev, NODE_ENV: "production" }), /example/, "without NEXUS_ENV, NODE_ENV=production enforces the rules");
  });

  it("refuses unsafe production settings: no scanner, local files, plain HTTP", () => {
    assert.match(problems({ ...prod, SCANNER_DRIVER: "noop" }), /scans nothing/);
    assert.match(problems({ ...prod, STORAGE_DRIVER: "local-fs" }), /development/);
    assert.match(problems({ ...prod, NEXUS_APP_URL: "http://cms.example.com" }), /https/);
    assert.match(problems({ ...prod, AUTH_REQUIRE_EMAIL_VERIFICATION: "false" }), /verify email/);
    assert.match(problems({ ...prod, EMAIL_DRIVER: "console" }), /only prints emails/);
    assert.match(problems({ ...prod, WEBHOOK_ALLOW_INSECURE: "true" }), /internal addresses/);
    assert.match(problems({ ...dev, OIDC_ISSUER: "https://accounts.google.com" }), /Set all of OIDC/);
    assert.match(problems({ ...dev, EMAIL_DRIVER: "smtp" }), /SMTP_URL is required/);
  });
});
