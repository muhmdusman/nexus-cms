/**
 * SVG can carry scripts, event handlers and external references. NEXUS never serves uploaded SVG
 * files (they are rasterized and the original stays private), and it additionally rejects SVG that
 * contains active or external content. Rejecting is safer than hand-rolling a sanitizer.
 */
export function findSvgProblem(bytes: Uint8Array): string | null {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const checks: Array<[RegExp, string]> = [
    [/<\s*script\b/i, "contains a <script> element"],
    [/<\s*foreignObject\b/i, "contains a <foreignObject> element"],
    [/<\s*(iframe|embed|object|audio|video)\b/i, "contains an embedded-content element"],
    [/\son[a-z]+\s*=/i, "contains an event-handler attribute"],
    [/javascript\s*:/i, "contains a javascript: URL"],
    [/data\s*:\s*text\/html/i, "contains a data:text/html URL"],
    [/<!\s*ENTITY/i, "declares an XML entity"],
    [/<!\s*DOCTYPE[^>]*\[/i, "has an internal DTD subset"],
    [/<\s*use\b[^>]*\b(?:xlink:)?href\s*=\s*["'](?!#)/i, "references an external resource via <use>"],
    [/<\s*image\b[^>]*\b(?:xlink:)?href\s*=\s*["'](?!data:image\/(png|jpeg|gif|webp);base64,)/i, "references an external image"],
    [/url\(\s*["']?\s*(?!#)(?:https?:|file:|\/\/)/i, "references an external URL in CSS or attributes"],
    [/@import\b/i, "uses CSS @import"],
  ];
  for (const [re, reason] of checks) if (re.test(text)) return reason;
  return null;
}
