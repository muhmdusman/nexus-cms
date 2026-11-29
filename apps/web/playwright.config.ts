import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.NEXUS_APP_URL ?? "http://localhost:3000";

/** The app, the worker and the backing services are started by the caller (CI workflow or a developer). */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-artifacts/results",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "./e2e-artifacts/report" }]] : "list",
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure", viewport: { width: 1360, height: 900 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 900 } } }],
});
