/**
 * HTTP byte ranges (RFC 9110 §14) for media delivery. Pure functions, no imports, so they are unit-testable with
 * `node --test`. Only single ranges are honoured; multi-range requests get the full body (allowed by the RFC).
 */

export type RangeResult = { kind: "full" } | { kind: "partial"; start: number; end: number } | { kind: "unsatisfiable" };

export function parseRange(header: string | null, size: number): RangeResult {
  if (!header) return { kind: "full" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return { kind: "full" }; // unknown unit or multiple ranges: ignore the header
  const [, a, b] = m;
  if (a === "" && b === "") return { kind: "full" };
  if (size === 0) return { kind: "unsatisfiable" };
  let start: number;
  let end: number;
  if (a === "") {
    // suffix: the last N bytes
    const n = Number(b);
    if (n === 0) return { kind: "unsatisfiable" };
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === "" ? size - 1 : Math.min(Number(b), size - 1);
    if (b !== "" && Number(b) < start) return { kind: "full" }; // syntactically invalid: ignore
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size) return { kind: "unsatisfiable" };
  return { kind: "partial", start, end };
}

/** Zero-copy view typed for the Response constructor (storage adapters return ArrayBuffer-backed arrays). */
const view = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b.buffer as ArrayBuffer, b.byteOffset, b.byteLength);

/**
 * Builds the response for a stored body, honouring a Range header. `headers` are copied onto every response
 * (Content-Type, caching, security headers).
 */
export function rangedResponse(body: Uint8Array, rangeHeader: string | null, headers: Record<string, string>, method: "GET" | "HEAD" = "GET"): Response {
  const size = body.byteLength;
  const r = parseRange(rangeHeader, size);
  const base = { ...headers, "Accept-Ranges": "bytes" };
  if (r.kind === "unsatisfiable") return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
  if (r.kind === "full") {
    return new Response(method === "HEAD" ? null : view(body), { status: 200, headers: { ...base, "Content-Length": String(size) } });
  }
  const slice = body.subarray(r.start, r.end + 1);
  return new Response(method === "HEAD" ? null : view(slice), {
    status: 206,
    headers: { ...base, "Content-Range": `bytes ${r.start}-${r.end}/${size}`, "Content-Length": String(slice.byteLength) },
  });
}
