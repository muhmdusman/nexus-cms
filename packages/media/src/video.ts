import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface VideoProbe {
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
}

export interface TranscodedVideo {
  /** H.264/AAC MP4 with the moov atom at the start (streams before it is fully downloaded). */
  mp4: Uint8Array;
  /** JPEG frame used to build poster and thumbnail images. */
  poster: Uint8Array;
  width: number;
  height: number;
  durationSeconds: number;
}

/** Thrown when video processing is not available in this deployment. The upload is rejected, not retried. */
export class VideoUnsupportedError extends Error {
  constructor(message = "video processing is not enabled on this server") {
    super(message);
    this.name = "VideoUnsupportedError";
  }
}

/** Thrown when the file is not a readable video. The upload is rejected, not retried. */
export class UnreadableVideoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnreadableVideoError";
  }
}

/**
 * Video processing port. Default adapter: local ffmpeg. A cloud adapter (for example AWS Elemental MediaConvert)
 * implements the same two calls; long transcodes then run outside the worker process.
 */
export interface VideoProcessor {
  readonly name: string;
  probe(bytes: Uint8Array): Promise<VideoProbe>;
  transcode(bytes: Uint8Array, options: { maxHeight: number }): Promise<TranscodedVideo>;
}

export class DisabledVideoProcessor implements VideoProcessor {
  readonly name = "disabled";
  async probe(): Promise<VideoProbe> {
    throw new VideoUnsupportedError();
  }
  async transcode(): Promise<TranscodedVideo> {
    throw new VideoUnsupportedError();
  }
}

export interface FfmpegOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  /** Hard limit for one transcode. */
  timeoutMs?: number;
  /** Threads ffmpeg may use. */
  threads?: number;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => {
      if (stdout.length < 1_000_000) stdout += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-20_000);
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${cmd} timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** Local ffmpeg/ffprobe. Inputs go through temporary files that are always removed. */
export class FfmpegVideoProcessor implements VideoProcessor {
  readonly name = "ffmpeg";
  readonly #o: Required<FfmpegOptions>;

  constructor(options: FfmpegOptions = {}) {
    this.#o = { ffmpegPath: "ffmpeg", ffprobePath: "ffprobe", timeoutMs: 10 * 60_000, threads: 2, ...options };
  }

  /** True when the binaries can be executed. */
  async available(): Promise<boolean> {
    try {
      const r = await run(this.#o.ffmpegPath, ["-version"], 10_000);
      const p = await run(this.#o.ffprobePath, ["-version"], 10_000);
      return r.code === 0 && p.code === 0;
    } catch {
      return false;
    }
  }

  async #withTemp<T>(bytes: Uint8Array, fn: (dir: string, input: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), "nexus-video-"));
    try {
      const input = join(dir, "input");
      await writeFile(input, bytes);
      return await fn(dir, input);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async #probeFile(input: string): Promise<VideoProbe> {
    let r;
    try {
      r = await run(this.#o.ffprobePath, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", input], 60_000);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new VideoUnsupportedError("ffprobe is not installed on this server");
      throw e;
    }
    if (r.code !== 0) throw new UnreadableVideoError(`not a readable video: ${r.stderr.trim().split("\n").pop() ?? "ffprobe failed"}`);
    const info = JSON.parse(r.stdout) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
    };
    const v = info.streams?.find((s) => s.codec_type === "video");
    const a = info.streams?.find((s) => s.codec_type === "audio");
    const duration = Number(info.format?.duration);
    if (!v || !v.width || !v.height || !v.codec_name) throw new UnreadableVideoError("the file contains no video stream");
    if (!Number.isFinite(duration) || duration <= 0) throw new UnreadableVideoError("the video has no readable duration");
    return { durationSeconds: duration, width: v.width, height: v.height, videoCodec: v.codec_name, audioCodec: a?.codec_name ?? null };
  }

  probe(bytes: Uint8Array): Promise<VideoProbe> {
    return this.#withTemp(bytes, (_dir, input) => this.#probeFile(input));
  }

  transcode(bytes: Uint8Array, options: { maxHeight: number }): Promise<TranscodedVideo> {
    return this.#withTemp(bytes, async (dir, input) => {
      const probe = await this.#probeFile(input);
      const out = join(dir, "out.mp4");
      const poster = join(dir, "poster.jpg");
      const maxH = Math.max(144, Math.floor(options.maxHeight / 2) * 2);
      const scale = `scale=-2:'min(${maxH},trunc(ih/2)*2)'`;
      const t = await run(
        this.#o.ffmpegPath,
        [
          "-nostdin",
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-i",
          input,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "23",
          "-vf",
          scale,
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          "-map_metadata",
          "-1",
          "-threads",
          String(this.#o.threads),
          out,
        ],
        this.#o.timeoutMs,
      );
      if (t.code !== 0) throw new UnreadableVideoError(`the video could not be converted: ${t.stderr.trim().split("\n").pop() ?? "ffmpeg failed"}`);
      const at = Math.min(1, probe.durationSeconds / 2).toFixed(2);
      const p = await run(
        this.#o.ffmpegPath,
        ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-ss", at, "-i", out, "-frames:v", "1", "-q:v", "3", poster],
        120_000,
      );
      if (p.code !== 0) throw new UnreadableVideoError("could not extract a poster frame");
      const outProbe = await this.#probeFile(out);
      return {
        mp4: new Uint8Array(await readFile(out)),
        poster: new Uint8Array(await readFile(poster)),
        width: outProbe.width,
        height: outProbe.height,
        durationSeconds: outProbe.durationSeconds,
      };
    });
  }
}
