import { NextResponse, type NextRequest } from "next/server";

const EMBED_ORIGINS = "https://www.youtube-nocookie.com https://player.vimeo.com";

function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Per-request Content-Security-Policy with a nonce. Scripts run only if Next.js rendered them with the nonce
 * ('strict-dynamic' lets those load their chunks). Browsers upload straight to object storage, so its origin is
 * allowed for fetch. Public pages may embed YouTube/Vimeo players and post newsletter forms to https endpoints.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const appUrl = process.env.NEXUS_APP_URL ?? "";
  const storage = originOf(process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT);
  const publicSite = request.nextUrl.pathname.startsWith("/s/");
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes come from React components (Radix, Tiptap); no inline scripts are allowed.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self'${storage ? ` ${storage}` : ""}${dev ? " ws: wss:" : ""}`,
    `frame-src ${EMBED_ORIGINS}`,
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self'${publicSite ? " https:" : ""}`,
    "frame-ancestors 'none'",
    ...(appUrl.startsWith("https://") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: API routes, served assets and build files set their own headers.
      source: "/((?!api|assets|_next/static|_next/image|favicon.ico|.*\\.xml$|.*\\.txt$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
