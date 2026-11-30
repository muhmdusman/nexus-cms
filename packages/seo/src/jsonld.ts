/**
 * schema.org JSON-LD builders. Rule for every builder: required data that is missing or invalid throws
 * InvalidStructuredDataError; optional data that is unusable (relative URL, malformed language tag) is omitted.
 * Optional dates that are provided but not ISO 8601 also throw, because a wrong date is misleading.
 */
import { InvalidStructuredDataError, isAbsoluteHttpUrl, isIsoDate, type JsonLd } from "./core.ts";

const CONTEXT = "https://schema.org";

/** schema.org types this package builds and validates. */
export const SUPPORTED_JSONLD_TYPES = [
  "Article",
  "BlogPosting",
  "Organization",
  "Person",
  "Product",
  "BreadcrumbList",
  "WebSite",
  "WebPage",
  "CollectionPage",
  "FAQPage",
] as const;
export type SupportedJsonLdType = (typeof SUPPORTED_JSONLD_TYPES)[number];

const requireName = (value: unknown, what: string): string => {
  const v = typeof value === "string" ? value.trim() : "";
  if (v === "") throw new InvalidStructuredDataError(`${what} needs a non-empty name`);
  return v;
};
const requireUrl = (value: unknown, what: string): string => {
  if (!isAbsoluteHttpUrl(value)) throw new InvalidStructuredDataError(`${what} url must be an absolute http(s) URL`);
  return value;
};
const optText = (key: string, value: string | null | undefined): JsonLd => (value?.trim() ? { [key]: value.trim() } : {});
const optUrl = (key: string, value: string | null | undefined): JsonLd => (isAbsoluteHttpUrl(value) ? { [key]: value } : {});
const optDate = (key: string, value: string | null | undefined, what: string): JsonLd => {
  if (value === undefined || value === null || value === "") return {};
  if (!isIsoDate(value)) throw new InvalidStructuredDataError(`${what} ${key} must be an ISO 8601 date`);
  return { [key]: value };
};
const LANGUAGE_TAG = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;
const optLanguage = (value: string | null | undefined): JsonLd => (value && LANGUAGE_TAG.test(value.trim()) ? { inLanguage: value.trim() } : {});
const sameAsList = (urls: readonly string[] | null | undefined): JsonLd => {
  const list = [...new Set((urls ?? []).filter(isAbsoluteHttpUrl))];
  return list.length ? { sameAs: list } : {};
};

// ---------------------------------------------------------------------------------------------------------------
// Article / BlogPosting

export interface BlogPostingInput {
  headline: string;
  description?: string | undefined;
  url: string;
  imageUrls?: string[];
  datePublished: string;
  dateModified?: string | undefined;
  authorName?: string | undefined;
  publisherName: string;
}

export interface ArticleAuthor {
  name: string;
  url?: string | null | undefined;
}

export interface ArticleInput extends Omit<BlogPostingInput, "publisherName"> {
  /** Defaults to "BlogPosting". */
  type?: "BlogPosting" | "Article";
  /** Several Person authors. Takes precedence over `authorName`. Entries with empty names are dropped. */
  authors?: ArticleAuthor[] | undefined;
  /** Publisher Organization. Omitted when empty. */
  publisherName?: string | undefined;
}

/**
 * schema.org Article or BlogPosting. Throws rather than emitting incomplete or misleading data: Google requires a
 * headline and a valid publish date, and an invalid URL would make the markup meaningless. Dates accept anything
 * Date.parse understands (kept for compatibility) and are always emitted as ISO 8601 UTC.
 */
export function articleJsonLd(input: ArticleInput): JsonLd {
  const type = input.type ?? "BlogPosting";
  if (type !== "BlogPosting" && type !== "Article") throw new InvalidStructuredDataError(`unsupported article type ${String(type)}`);
  const headline = input.headline.trim();
  if (headline === "") throw new InvalidStructuredDataError(`${type} needs a headline`);
  if (headline.length > 110) throw new InvalidStructuredDataError(`${type} headline should be at most 110 characters`);
  if (!isAbsoluteHttpUrl(input.url)) throw new InvalidStructuredDataError(`${type} url must be an absolute http(s) URL`);
  if (Number.isNaN(Date.parse(input.datePublished))) throw new InvalidStructuredDataError("datePublished must be an ISO 8601 date");
  if (input.dateModified !== undefined && Number.isNaN(Date.parse(input.dateModified)))
    throw new InvalidStructuredDataError("dateModified must be an ISO 8601 date");
  const images = (input.imageUrls ?? []).filter(isAbsoluteHttpUrl);

  const people = (input.authors?.length ? input.authors : input.authorName !== undefined ? [{ name: input.authorName }] : [])
    .filter((a) => a.name?.trim())
    .map((a) => ({ "@type": "Person", name: a.name.trim(), ...optUrl("url", a.url) }));
  const publisher = input.publisherName?.trim();

  return {
    "@context": CONTEXT,
    "@type": type,
    headline,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    mainEntityOfPage: { "@type": "WebPage", "@id": input.url },
    url: input.url,
    ...(images.length ? { image: images } : {}),
    datePublished: new Date(input.datePublished).toISOString(),
    dateModified: new Date(input.dateModified ?? input.datePublished).toISOString(),
    ...(people.length === 1 ? { author: people[0] } : people.length > 1 ? { author: people } : {}),
    ...(publisher ? { publisher: { "@type": "Organization", name: publisher } } : {}),
  };
}

/** schema.org BlogPosting. Compatible wrapper around articleJsonLd. */
export function blogPostingJsonLd(input: BlogPostingInput): JsonLd {
  return articleJsonLd({ ...input, type: "BlogPosting" });
}

// ---------------------------------------------------------------------------------------------------------------
// Breadcrumbs, site, organisation, people, pages

export function breadcrumbListJsonLd(items: Array<{ name: string; url: string }>): JsonLd {
  if (items.length === 0) throw new InvalidStructuredDataError("BreadcrumbList needs at least one item");
  for (const i of items) {
    if (i.name.trim() === "" || !isAbsoluteHttpUrl(i.url)) throw new InvalidStructuredDataError("every breadcrumb needs a name and an absolute URL");
  }
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: items.map((i, idx) => ({ "@type": "ListItem", position: idx + 1, name: i.name, item: i.url })),
  };
}

export interface WebsiteInput {
  name: string;
  url: string;
  description?: string | null | undefined;
  /** BCP 47 tag such as "en" or "pt-BR". Omitted when malformed. */
  inLanguage?: string | null | undefined;
}

export function websiteJsonLd(input: WebsiteInput): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "WebSite",
    name: requireName(input.name, "WebSite"),
    url: requireUrl(input.url, "WebSite"),
    ...optText("description", input.description),
    ...optLanguage(input.inLanguage),
  };
}

export interface OrganizationInput {
  name: string;
  url: string;
  logoUrl?: string | null | undefined;
  /** Profile URLs. Non-absolute entries are dropped. */
  sameAs?: string[] | null | undefined;
}

export function organizationJsonLd(input: OrganizationInput): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "Organization",
    name: requireName(input.name, "Organization"),
    url: requireUrl(input.url, "Organization"),
    ...optUrl("logo", input.logoUrl),
    ...sameAsList(input.sameAs),
  };
}

export interface PersonInput {
  name: string;
  url?: string | null | undefined;
  description?: string | null | undefined;
  imageUrl?: string | null | undefined;
  jobTitle?: string | null | undefined;
  sameAs?: string[] | null | undefined;
}

export function personJsonLd(input: PersonInput): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "Person",
    name: requireName(input.name, "Person"),
    ...optUrl("url", input.url),
    ...optText("description", input.description),
    ...optUrl("image", input.imageUrl),
    ...optText("jobTitle", input.jobTitle),
    ...sameAsList(input.sameAs),
  };
}

export interface WebPageInput {
  name: string;
  url: string;
  description?: string | null | undefined;
  /** Strict ISO 8601; throws when provided and malformed. Emitted as given. */
  datePublished?: string | null | undefined;
  dateModified?: string | null | undefined;
  /** Absolute "@id" of a BreadcrumbList on the same page, e.g. "https://a.co/p#breadcrumb". */
  breadcrumbId?: string | null | undefined;
  inLanguage?: string | null | undefined;
}

export function webPageJsonLd(input: WebPageInput): JsonLd {
  const published = optDate("datePublished", input.datePublished, "WebPage");
  const modified = optDate("dateModified", input.dateModified, "WebPage");
  if (input.datePublished && input.dateModified && Date.parse(input.dateModified) < Date.parse(input.datePublished)) {
    throw new InvalidStructuredDataError("WebPage dateModified is earlier than datePublished");
  }
  return {
    "@context": CONTEXT,
    "@type": "WebPage",
    name: requireName(input.name, "WebPage"),
    url: requireUrl(input.url, "WebPage"),
    ...optText("description", input.description),
    ...published,
    ...modified,
    ...(isAbsoluteHttpUrl(input.breadcrumbId) ? { breadcrumb: { "@id": input.breadcrumbId } } : {}),
    ...optLanguage(input.inLanguage),
  };
}

export interface CollectionPageInput {
  name: string;
  url: string;
  description?: string | null | undefined;
}

/** For category, tag and author listing pages. */
export function collectionPageJsonLd(input: CollectionPageInput): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "CollectionPage",
    name: requireName(input.name, "CollectionPage"),
    url: requireUrl(input.url, "CollectionPage"),
    ...optText("description", input.description),
  };
}

export const FAQ_MAX_ITEMS = 100;

/**
 * FAQPage. Questions and answers are trimmed; items with an empty question or answer are dropped; at most
 * FAQ_MAX_ITEMS items are kept (in order). Throws when no usable item remains.
 */
export function faqPageJsonLd(items: Array<{ question: string; answer: string }>): JsonLd {
  if (items.length === 0) throw new InvalidStructuredDataError("FAQPage needs at least one question");
  const usable = items
    .map((i) => ({ question: (i.question ?? "").trim(), answer: (i.answer ?? "").trim() }))
    .filter((i) => i.question !== "" && i.answer !== "")
    .slice(0, FAQ_MAX_ITEMS);
  if (usable.length === 0) throw new InvalidStructuredDataError("FAQPage needs at least one question with a non-empty answer");
  return {
    "@context": CONTEXT,
    "@type": "FAQPage",
    mainEntity: usable.map((i) => ({ "@type": "Question", name: i.question, acceptedAnswer: { "@type": "Answer", text: i.answer } })),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Serialization and validation

/**
 * Serializes JSON-LD for an inline <script type="application/ld+json">. Content inside a script element is not
 * HTML-escaped, so `<`, `>`, `&` and the JS line separators are written as unicode escapes. This stops a value
 * such as "</script><script>..." from closing the element.
 */
export function serializeJsonLd(data: JsonLd | JsonLd[]): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export type JsonLdValidation = { ok: true } | { ok: false; errors: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";

function validateOne(d: unknown, at: string): string[] {
  if (!isObj(d)) return [`${at}: must be an object`];
  const errors: string[] = [];
  const err = (msg: string): void => void errors.push(`${at}: ${msg}`);
  if (d["@context"] !== CONTEXT) err(`@context must be "${CONTEXT}"`);
  const type = d["@type"];
  if (typeof type !== "string" || !(SUPPORTED_JSONLD_TYPES as readonly string[]).includes(type)) {
    err(`@type ${JSON.stringify(type)} is not supported (supported: ${SUPPORTED_JSONLD_TYPES.join(", ")})`);
    return errors;
  }
  const need = (key: string): void => {
    if (!nonEmpty(d[key])) err(`${type} requires a non-empty "${key}"`);
  };
  const needUrl = (key: string, required: boolean): void => {
    if (d[key] === undefined) {
      if (required) err(`${type} requires "${key}"`);
    } else if (!isAbsoluteHttpUrl(d[key])) err(`${type} "${key}" must be an absolute http(s) URL`);
  };
  const dateIfPresent = (key: string): void => {
    if (d[key] !== undefined && !isIsoDate(d[key])) err(`${type} "${key}" must be an ISO 8601 date`);
  };
  switch (type as SupportedJsonLdType) {
    case "Article":
    case "BlogPosting": {
      need("headline");
      if (typeof d.headline === "string" && d.headline.length > 110) err(`${type} headline is longer than 110 characters`);
      if (d.datePublished === undefined) err(`${type} requires "datePublished"`);
      dateIfPresent("datePublished");
      dateIfPresent("dateModified");
      needUrl("url", false);
      const authors = d.author === undefined ? [] : Array.isArray(d.author) ? d.author : [d.author];
      authors.forEach((a, i) => {
        if (!isObj(a) || !nonEmpty(a.name)) err(`${type} author[${i}] needs a name`);
      });
      if (d.publisher !== undefined && (!isObj(d.publisher) || !nonEmpty(d.publisher.name))) err(`${type} publisher needs a name`);
      break;
    }
    case "Organization":
      need("name");
      needUrl("url", false);
      needUrl("logo", false);
      break;
    case "Person":
      need("name");
      needUrl("url", false);
      break;
    case "Product":
      need("name");
      if (d.offers === undefined && d.review === undefined && d.aggregateRating === undefined)
        err(`Product requires one of "offers", "review" or "aggregateRating"`);
      break;
    case "BreadcrumbList": {
      const list = d.itemListElement;
      if (!Array.isArray(list) || list.length === 0) {
        err(`BreadcrumbList requires a non-empty "itemListElement"`);
        break;
      }
      list.forEach((item, i) => {
        if (!isObj(item)) return err(`itemListElement[${i}] must be an object`);
        if (item.position !== i + 1) err(`itemListElement[${i}] position must be ${i + 1}`);
        if (!nonEmpty(item.name)) err(`itemListElement[${i}] needs a name`);
        // Google allows the last crumb (the current page) to omit "item".
        const itemUrl = isObj(item.item) ? item.item["@id"] : item.item;
        if (itemUrl === undefined ? i < list.length - 1 : !isAbsoluteHttpUrl(itemUrl)) err(`itemListElement[${i}] needs an absolute "item" URL`);
      });
      break;
    }
    case "WebSite":
    case "WebPage":
    case "CollectionPage":
      need("name");
      needUrl("url", true);
      dateIfPresent("datePublished");
      dateIfPresent("dateModified");
      break;
    case "FAQPage": {
      const qs = d.mainEntity;
      if (!Array.isArray(qs) || qs.length === 0) {
        err(`FAQPage requires a non-empty "mainEntity"`);
        break;
      }
      if (qs.length > FAQ_MAX_ITEMS) err(`FAQPage has more than ${FAQ_MAX_ITEMS} questions`);
      qs.forEach((q, i) => {
        if (!isObj(q) || q["@type"] !== "Question" || !nonEmpty(q.name)) return err(`mainEntity[${i}] must be a Question with a name`);
        if (!isObj(q.acceptedAnswer) || q.acceptedAnswer["@type"] !== "Answer" || !nonEmpty(q.acceptedAnswer.text))
          err(`mainEntity[${i}] needs an acceptedAnswer with text`);
      });
      break;
    }
  }
  return errors;
}

/** Checks built JSON-LD (one object or an array) before it is rendered. */
export function validateJsonLd(data: unknown): JsonLdValidation {
  const errors = Array.isArray(data)
    ? data.length === 0
      ? ["JSON-LD array is empty"]
      : data.flatMap((d, i) => validateOne(d, `[${i}]`))
    : validateOne(data, "$");
  return errors.length ? { ok: false, errors } : { ok: true };
}
