import { createHmac, timingSafeEqual } from "node:crypto";
import { assertSafeKey, PROCESSED_PREFIX } from "../object-key.ts";
import type { AssetDelivery } from "../ports/delivery.ts";

export interface LocalAssetDeliveryOptions {
  /** Origin that serves `/assets/*` (the app itself in local mode, or a reverse proxy). */
  publicBaseUrl: string;
  signingSecret: string;
  now?: () => Date;
}

/**
 * Delivery served by the app itself. Only `processed/` keys are deliverable, so unscanned
 * quarantine uploads can never get a URL, even by mistake.
 */
export class LocalAssetDelivery implements AssetDelivery {
  readonly #o: Required<LocalAssetDeliveryOptions>;

  constructor(options: LocalAssetDeliveryOptions) {
    if (options.signingSecret.length < 32) throw new Error("signingSecret must be at least 32 characters");
    this.#o = { now: () => new Date(), ...options };
  }

  publicUrl(key: string): string {
    this.#assertDeliverable(key);
    // Originals are preserved privately (they may be unsanitized SVG, or carry GPS metadata).
    if (key.split("/").includes("original")) throw new Error("Originals are private: use signedUrl()");
    return `${this.#base()}/assets/${encodeKey(key)}`;
  }

  async signedUrl(key: string, ttlSeconds: number): Promise<string> {
    this.#assertDeliverable(key);
    const exp = Math.floor(this.#o.now().getTime() / 1000) + ttlSeconds;
    return `${this.#base()}/assets/${encodeKey(key)}?exp=${exp}&sig=${this.#sign(key, exp)}`;
  }

  /** For the app's asset route: true if the signature is valid and unexpired. */
  verifySigned(key: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp * 1000 <= this.#o.now().getTime()) return false;
    const expected = Buffer.from(this.#sign(key, exp), "hex");
    const given = Buffer.from(sig, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  async purge(_keys: string[]): Promise<void> {
    // Nothing is cached outside the app in local mode.
  }

  #assertDeliverable(key: string): void {
    assertSafeKey(key);
    if (!key.startsWith(PROCESSED_PREFIX)) throw new Error(`Only ${PROCESSED_PREFIX} objects can be delivered`);
  }

  #sign(key: string, exp: number): string {
    return createHmac("sha256", this.#o.signingSecret).update(`${key}\n${exp}`).digest("hex");
  }

  #base(): string {
    return this.#o.publicBaseUrl.replace(/\/$/, "");
  }
}

function encodeKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}
