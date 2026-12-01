import { connect, type Socket } from "node:net";
import type { MalwareScanner, ScanInput, ScanVerdict } from "../ports/scanner.ts";

/**
 * Reports every file as clean. For local development ONLY.
 * Refuses to construct without explicit acknowledgement and refuses to run in production.
 */
export class NoopScanner implements MalwareScanner {
  readonly name = "noop";

  constructor(options: { iUnderstandThisDoesNotScan: true }, env: { NODE_ENV?: string | undefined } = process.env) {
    if (options?.iUnderstandThisDoesNotScan !== true) throw new Error("NoopScanner requires explicit acknowledgement");
    if (env.NODE_ENV === "production") throw new Error("NoopScanner must not be used when NODE_ENV=production");
  }

  async scan(_input: ScanInput): Promise<ScanVerdict> {
    return { status: "clean" };
  }
}

export interface ClamAvScannerOptions {
  host: string;
  port?: number;
  timeoutMs?: number;
  /** Must not exceed clamd's StreamMaxLength (default 25 MB); larger inputs return an error verdict. */
  maxBytes?: number;
  chunkBytes?: number;
}

/** Scans via the clamd INSTREAM protocol over TCP. Any failure yields `error`, never `clean`. */
export class ClamAvScanner implements MalwareScanner {
  readonly name = "clamav";
  readonly #o: Required<ClamAvScannerOptions>;

  constructor(options: ClamAvScannerOptions) {
    this.#o = { port: 3310, timeoutMs: 30_000, maxBytes: 25 * 1024 * 1024, chunkBytes: 64 * 1024, ...options };
  }

  async scan(input: ScanInput): Promise<ScanVerdict> {
    if (input.bytes.byteLength > this.#o.maxBytes) {
      return { status: "error", reason: `file exceeds scanner limit of ${this.#o.maxBytes} bytes` };
    }
    let reply: string;
    try {
      reply = await this.#exchange((socket) => {
        socket.write("zINSTREAM\0");
        for (let i = 0; i < input.bytes.byteLength; i += this.#o.chunkBytes) {
          const chunk = input.bytes.subarray(i, i + this.#o.chunkBytes);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(chunk.byteLength);
          socket.write(len);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4)); // zero-length chunk terminates the stream
      });
    } catch (e) {
      return { status: "error", reason: e instanceof Error ? e.message : String(e) };
    }
    return parseClamReply(reply);
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.#exchange((s) => void s.write("zPING\0"))) === "PONG";
    } catch {
      return false;
    }
  }

  #exchange(send: (socket: Socket) => void): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.#o.host, port: this.#o.port });
      const chunks: Buffer[] = [];
      let settled = false;
      const finish = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        fn();
      };
      socket.setTimeout(this.#o.timeoutMs, () => finish(() => reject(new Error("clamd timeout"))));
      socket.once("connect", () => send(socket));
      socket.on("data", (d: Buffer) => {
        chunks.push(d);
        if (d.includes(0)) finish(() => resolve(Buffer.concat(chunks).toString("utf8").replace(/\0.*$/s, "").trim()));
      });
      socket.once("error", (e) => finish(() => reject(e)));
      socket.once("end", () =>
        finish(() => {
          const text = Buffer.concat(chunks).toString("utf8").replace(/\0/g, "").trim();
          if (text) resolve(text);
          else reject(new Error("clamd closed the connection without a reply"));
        }),
      );
    });
  }
}

export function parseClamReply(reply: string): ScanVerdict {
  const text = reply.trim();
  if (text === "stream: OK") return { status: "clean" };
  const found = /^stream: (.+) FOUND$/.exec(text);
  if (found?.[1]) return { status: "infected", signature: found[1] };
  return { status: "error", reason: `unexpected clamd reply: ${text.slice(0, 200)}` };
}
