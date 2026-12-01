import { faqItems } from "@nexus-cms/blocks";
import type { Document } from "@nexus-cms/editor";
import { faqPageJsonLd, InvalidStructuredDataError, organizationJsonLd, serializeJsonLd, websiteJsonLd, type JsonLd } from "@nexus-cms/seo";
import type { SiteContext } from "./data";

/**
 * Runs a JSON-LD builder and drops its output when the data is incomplete (the builders throw rather than emit
 * misleading markup). Other errors propagate.
 */
export function ld(build: () => JsonLd): JsonLd[] {
  try {
    return [build()];
  } catch (e) {
    if (e instanceof InvalidStructuredDataError) return [];
    throw e;
  }
}

/** FAQ questions of every faq block in a document, including reusable faq blocks. */
export function documentFaqItems(
  doc: Document | null,
  reusable: Map<string, { blockType: string; data: Record<string, unknown> }>,
): { question: string; answer: string }[] {
  if (!doc) return [];
  const out: { question: string; answer: string }[] = [];
  const visit = (n: Document["content"][number]): void => {
    if (n.type === "block" && n.attrs?.blockType === "faq") out.push(...faqItems(n));
    else if (n.type === "reusableBlock" && typeof n.attrs?.blockId === "string") {
      const b = reusable.get(n.attrs.blockId);
      if (b?.blockType === "faq") out.push(...faqItems({ blockType: "faq", data: b.data }));
    }
    n.content?.forEach(visit);
  };
  doc.content.forEach(visit);
  return out;
}

export const faqLd = (doc: Document | null, reusable: Map<string, { blockType: string; data: Record<string, unknown> }>): JsonLd[] => {
  const items = documentFaqItems(doc, reusable);
  return items.length ? ld(() => faqPageJsonLd(items)) : [];
};

/** WebSite and Organization markup for the home page. */
export function siteLd(ctx: SiteContext, logoUrl: string | null): JsonLd[] {
  const s = ctx.site.settings;
  return [
    ...ld(() =>
      websiteJsonLd({ name: ctx.site.name, url: ctx.siteUrl, description: s.description || s.seo.defaultDescription, inLanguage: ctx.site.defaultLocale }),
    ),
    ...ld(() => organizationJsonLd({ name: s.seo.organizationName || ctx.site.organizationName, url: ctx.siteUrl, logoUrl, sameAs: s.seo.sameAs })),
  ];
}

/** One `<script type="application/ld+json">` with the CSP nonce. serializeJsonLd escapes `<`, `>` and `&`. */
export function JsonLdScript({ data, nonce }: { data: JsonLd[]; nonce: string | undefined }) {
  if (data.length === 0) return null;
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
