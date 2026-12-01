import "server-only";
import type { ReactNode } from "react";
// Route handlers are bundled for the React Server Components layer, where `react-dom/server`'s
// renderToStaticMarkup is refused at build time ("You're importing a component that imports react-dom/server").
// Next aliases `react-dom/server.edge` to a supported streaming renderer in that layer, so render with it and
// collect the stream. Output matches renderToStaticMarkup for documents (verified in plain Node).
import { renderToReadableStream } from "react-dom/server.edge";

/**
 * Renders a static React tree (renderDocument output: host elements and hook-free components) to an HTML string.
 * Waits for the whole tree, drops text-node separator comments and any resource hints React hoists in front.
 */
export async function renderHtml(node: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(node, { onError: (e) => console.error("[api] render failed", e) });
  await stream.allReady;
  const html = await new Response(stream).text();
  // React escapes "<" and ">" in text and attribute values, so these patterns only match markup React produced.
  return html.replace(/^(?:<link\b[^>]*>)+/, "").replaceAll("<!-- -->", "");
}
