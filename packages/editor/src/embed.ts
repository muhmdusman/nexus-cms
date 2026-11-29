/**
 * Video embeds from third-party providers. Only YouTube and Vimeo are supported, and only their ids are
 * stored: the player URL is built at render time from a fixed template, so a stored document can never
 * point an iframe at an arbitrary origin.
 */

export const EMBED_PROVIDERS = ["youtube", "vimeo"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

export const EMBED_ID_PATTERNS: Readonly<Record<EmbedProvider, RegExp>> = {
  youtube: /^[A-Za-z0-9_-]{11}$/,
  vimeo: /^\d{1,12}$/,
};

export function isEmbedProvider(value: unknown): value is EmbedProvider {
  return value === "youtube" || value === "vimeo";
}

/** True if `videoId` is a well-formed id for `provider`. */
export function isValidEmbedId(provider: unknown, videoId: unknown): boolean {
  return isEmbedProvider(provider) && typeof videoId === "string" && EMBED_ID_PATTERNS[provider].test(videoId);
}

/** Privacy-friendly player URL (no-cookie YouTube domain, Vimeo do-not-track), or null for invalid input. */
export function embedPlayerSrc(provider: unknown, videoId: unknown): string | null {
  if (!isValidEmbedId(provider, videoId)) return null;
  return provider === "youtube" ? `https://www.youtube-nocookie.com/embed/${videoId as string}` : `https://player.vimeo.com/video/${videoId as string}?dnt=1`;
}

/** Canonical public watch URL, used for Markdown export. Null for invalid input. */
export function embedCanonicalUrl(provider: unknown, videoId: unknown): string | null {
  if (!isValidEmbedId(provider, videoId)) return null;
  return provider === "youtube" ? `https://www.youtube.com/watch?v=${videoId as string}` : `https://vimeo.com/${videoId as string}`;
}

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com"]);

/**
 * Parses a YouTube or Vimeo URL into provider and id. Supported forms:
 * youtube.com/watch?v=ID, youtu.be/ID, youtube.com/shorts/ID, youtube.com/embed/ID,
 * vimeo.com/ID, player.vimeo.com/video/ID. Everything else (other hosts, credentials, ports,
 * non-http(s) schemes, malformed ids) returns null.
 */
export function parseEmbedUrl(url: string): { provider: EmbedProvider; videoId: string } | null {
  if (typeof url !== "string") return null;
  const s = url.trim();
  if (s.length === 0 || s.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  const segs = u.pathname.split("/").filter(Boolean);
  const result = (provider: EmbedProvider, id: string | null | undefined) => (id && EMBED_ID_PATTERNS[provider].test(id) ? { provider, videoId: id } : null);

  if (host === "youtu.be") return segs.length === 1 ? result("youtube", segs[0]) : null;
  if (YOUTUBE_HOSTS.has(host)) {
    if (segs.length === 1 && segs[0] === "watch") return result("youtube", u.searchParams.get("v"));
    if (segs.length === 2 && (segs[0] === "shorts" || segs[0] === "embed")) return result("youtube", segs[1]);
    return null;
  }
  if (VIMEO_HOSTS.has(host)) return segs.length === 1 ? result("vimeo", segs[0]) : null;
  if (host === "player.vimeo.com") return segs.length === 2 && segs[0] === "video" ? result("vimeo", segs[1]) : null;
  return null;
}
