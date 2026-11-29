import { describe, it } from "node:test";
import { ClamAvScanner } from "../src/index.ts";
import { scannerContract } from "../src/testing/index.ts";

// Runs only when a real clamd is available (CI job "clamav"; locally: docker compose --profile clamav up -d).
const host = process.env.CLAMAV_HOST;
// The standard EICAR antivirus test string. It is harmless and is detected by every scanner by convention.
const EICAR = new TextEncoder().encode("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");

if (!host) {
  if (process.env.NEXUS_REQUIRE_CLAMAV === "1") throw new Error("CLAMAV_HOST is required (NEXUS_REQUIRE_CLAMAV=1)");
  describe("clamav (real daemon)", () => it("skipped: set CLAMAV_HOST to run", { skip: true }, () => {}));
} else {
  const scanner = new ClamAvScanner({ host, port: Number(process.env.CLAMAV_PORT ?? 3310) });
  scannerContract("clamav (real clamd)", async () => ({ scanner, infected: EICAR, cleanup: async () => {} }));
  describe("clamav (real daemon) specifics", () => {
    it("answers PING", async () => {
      if (!(await scanner.ping())) throw new Error("clamd did not answer PING");
    });
    it("scans a multi-megabyte clean file", async () => {
      const v = await scanner.scan({ filename: "big.bin", bytes: new Uint8Array(5 * 1024 * 1024).map((_, i) => (i * 31) % 251) });
      if (v.status !== "clean") throw new Error(`expected clean, got ${JSON.stringify(v)}`);
    });
    it("reports EICAR inside a larger file as infected", async () => {
      const body = new Uint8Array(200_000 + EICAR.length);
      body.set(EICAR, 100_000);
      const v = await scanner.scan({ filename: "mixed.bin", bytes: body });
      if (v.status !== "infected") throw new Error(`expected infected, got ${JSON.stringify(v)}`);
    });
  });
}
