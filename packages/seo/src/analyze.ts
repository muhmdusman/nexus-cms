/**
 * On-page SEO analyzer. Pure and deterministic: the same input always yields the same findings in the same order.
 * Findings describe what was measured and how to fix it. They never claim an effect on rankings.
 */
import { charLength, countPhrase, findPhrase, STOP_WORDS, tokenize } from "./text.ts";

export interface SeoAnalysisInput {
  title: string;
  seoTitle?: string | null | undefined;
  metaDescription?: string | null | undefined;
  slug: string;
  focusKeyword?: string | null | undefined;
  url?: string | null | undefined;
  /** Host of the site, used to classify internal vs external links. Falls back to the host of `url`. */
  siteHost?: string | null | undefined;
  text: string;
  wordCount: number;
  headings: { level: number; text: string }[];
  images: { alt: string | null }[];
  links: { href: string; text: string }[];
  robotsIndex?: boolean | undefined;
  /** Defaults to "post". */
  contentType?: "post" | "page" | "landing_page" | "author" | "category" | "tag" | (string & {}) | undefined;
  /** How many OTHER entries in the site share the same effective title / description (computed by the server). */
  duplicates?: { titles: number; descriptions: number } | undefined;
}

export type FindingSeverity = "problem" | "improvement" | "good";
export interface SeoFinding {
  id: string;
  severity: FindingSeverity;
  message: string;
  fix?: string;
}
export interface SeoAnalysis {
  score: number;
  findings: SeoFinding[];
  readability: { fleschReadingEase: number | null; averageSentenceLength: number | null; longSentencesRatio: number | null };
}

export const TITLE_MIN = 30;
export const TITLE_MAX = 60;
export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 160;
export const SLUG_MAX_LENGTH = 75;
export const SLUG_MAX_WORDS = 6;
export const KEYWORD_DENSITY_MIN = 0.5;
export const KEYWORD_DENSITY_MAX = 3;
export const LONG_SENTENCE_WORDS = 25;
export const LONG_SENTENCES_MAX_RATIO = 0.25;

/**
 * Weight of each check in the score. Checks that are not applicable produce no finding and do not count.
 *
 * Score formula:
 *   score = round(100 * Σ(weight × value) / Σ(weight))   over all findings
 *   value: good = 1, improvement = 0.5, problem = 0
 * So a problem costs twice as much as an improvement on the same check, and heavier checks (title, noindex,
 * content length) move the score more than cosmetic ones (external links). With no findings the score is 100.
 */
export const CHECK_WEIGHTS: Readonly<Record<string, number>> = {
  "title-missing": 3,
  "title-length": 2,
  "description-missing": 2,
  "description-length": 1.5,
  "slug-quality": 1,
  "headings-h1": 1.5,
  "headings-order": 1,
  "headings-none": 1,
  "images-alt": 1,
  "images-none": 0.5,
  "links-internal": 1,
  "links-external": 0.5,
  "links-empty-text": 0.5,
  "content-length": 2,
  "keyword-title": 2,
  "keyword-description": 1,
  "keyword-intro": 1,
  "keyword-headings": 1,
  "keyword-slug": 1,
  "keyword-density": 1.5,
  "duplicate-title": 2,
  "duplicate-description": 1,
  noindex: 3,
  "readability-sentences": 1,
};
const SEVERITY_VALUE: Record<FindingSeverity, number> = { good: 1, improvement: 0.5, problem: 0 };

const LISTING_TYPES = new Set(["author", "category", "tag"]);
const VAGUE_LINK_TEXT = new Set(["here", "click here"]);

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const round = (n: number, digits: number): number => Math.round(n * 10 ** digits) / 10 ** digits;

// ---------------------------------------------------------------------------------------------------------------
// Readability

/** Syllable estimate for an English word (vowel-group heuristic with silent-e handling). */
export function countSyllables(word: string): number {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w === "") return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|[^laeiouytd]ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  return Math.max(1, (w.match(/[aeiouy]{1,2}/g) ?? []).length);
}

const ENGLISH_HINTS = new Set([...STOP_WORDS].filter((w) => w.length > 1 && !["no", "me", "can", "do", "so", "on", "in", "am"].includes(w)));

/**
 * Heuristic: mostly ASCII letters and at least 15% common English function words. Words shared with other
 * languages ("no", "me", "on", "in"...) do not count as evidence.
 */
export function looksEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return false;
  const ascii = letters.filter((c) => /[a-zA-Z]/.test(c)).length;
  if (ascii / letters.length < 0.9) return false;
  const words = tokenize(text);
  if (words.length < 5) return false;
  return words.filter((w) => ENGLISH_HINTS.has(w)).length / words.length >= 0.15;
}

function readability(text: string): SeoAnalysis["readability"] {
  const empty = { fleschReadingEase: null, averageSentenceLength: null, longSentencesRatio: null };
  if (!looksEnglish(text)) return empty;
  const sentences = text
    .split(/(?<=[.!?\u2026])\s+|\n+/)
    .map((s) => tokenize(s))
    .filter((w) => w.length > 0);
  const words = sentences.flat();
  if (words.length === 0) return empty;
  const syllables = words.reduce((n, w) => n + countSyllables(w), 0);
  const wps = words.length / sentences.length;
  // Flesch Reading Ease, clamped to the conventional 0-100 range.
  const flesch = 206.835 - 1.015 * wps - 84.6 * (syllables / words.length);
  return {
    fleschReadingEase: round(Math.min(100, Math.max(0, flesch)), 1),
    averageSentenceLength: round(wps, 1),
    longSentencesRatio: round(sentences.filter((s) => s.length > LONG_SENTENCE_WORDS).length / sentences.length, 2),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Links

const normalizeHost = (h: string): string =>
  h
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return normalizeHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

/** "internal", "external", or null for anchors, mailto:, tel:, javascript: and unparseable hrefs. */
function classifyLink(href: string, siteHost: string | null): "internal" | "external" | null {
  const h = href.trim();
  if (h === "" || h.startsWith("#")) return null;
  if (h.startsWith("//")) {
    const host = hostOf(`https:${h}`);
    return host === null ? null : siteHost !== null && host === siteHost ? "internal" : "external";
  }
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(h)?.[1]?.toLowerCase();
  if (scheme === undefined) return "internal"; // relative URL
  if (scheme !== "http" && scheme !== "https") return null;
  const host = hostOf(h);
  if (host === null) return null;
  return siteHost !== null && host === siteHost ? "internal" : "external";
}

// ---------------------------------------------------------------------------------------------------------------
// Analyzer

export function analyzeSeo(input: SeoAnalysisInput): SeoAnalysis {
  const findings: SeoFinding[] = [];
  const add = (id: string, severity: FindingSeverity, message: string, fix?: string): void => {
    findings.push(fix === undefined ? { id, severity, message } : { id, severity, message, fix });
  };

  const type = input.contentType ?? "post";
  const isListing = LISTING_TYPES.has(type);
  const title = (input.seoTitle?.trim() || input.title?.trim() || "").replace(/\s+/g, " ");
  const description = (input.metaDescription?.trim() ?? "").replace(/\s+/g, " ");
  const slug = safeDecode(input.slug ?? "")
    .trim()
    .replace(/^\/+|\/+$/g, "");
  const keyword = tokenize(input.focusKeyword ?? "");
  const keywordLabel = (input.focusKeyword ?? "").trim();
  const keywordCore = keyword.filter((w) => !STOP_WORDS.has(w));
  const keywordSlugWords = keywordCore.length ? keywordCore : keyword;
  const textWords = tokenize(input.text ?? "");
  const wordCount = Number.isFinite(input.wordCount) && input.wordCount >= 0 ? input.wordCount : textWords.length;
  const headings = input.headings ?? [];
  const images = input.images ?? [];
  const links = input.links ?? [];

  // Indexing
  if (input.robotsIndex === false) {
    add(
      "noindex",
      "problem",
      "This page is set to noindex, so search engines will not show it in search results.",
      "Turn on indexing in the SEO settings if this page should appear in search results.",
    );
  }

  // Title
  if (title === "") {
    add("title-missing", "problem", "The page has no title.", "Add a title that describes the page in 30 to 60 characters.");
  } else {
    const len = charLength(title);
    if (len > TITLE_MAX)
      add(
        "title-length",
        "improvement",
        `The SEO title is ${len} characters. Titles longer than ${TITLE_MAX} characters may be truncated in search results.`,
        `Shorten the SEO title by ${len - TITLE_MAX} characters, keeping the most important words first.`,
      );
    else if (len < TITLE_MIN)
      add(
        "title-length",
        "improvement",
        `The SEO title is ${plural(len, "character")}, which is short.`,
        `Add ${TITLE_MIN - len} or more characters so the title describes the page in ${TITLE_MIN} to ${TITLE_MAX} characters.`,
      );
    else add("title-length", "good", `The SEO title is ${len} characters, within the ${TITLE_MIN}-${TITLE_MAX} range.`);
  }

  // Description
  if (description === "") {
    add(
      "description-missing",
      "improvement",
      "There is no meta description. Search engines will build a snippet from the page text instead.",
      `Write a meta description of ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX} characters that summarises the page.`,
    );
  } else {
    const len = charLength(description);
    if (len > DESCRIPTION_MAX)
      add(
        "description-length",
        "improvement",
        `The meta description is ${len} characters. Descriptions longer than ${DESCRIPTION_MAX} characters may be truncated.`,
        `Shorten it by ${len - DESCRIPTION_MAX} characters.`,
      );
    else if (len < DESCRIPTION_MIN)
      add(
        "description-length",
        "improvement",
        `The meta description is ${plural(len, "character")}, which is short.`,
        `Expand it to at least ${DESCRIPTION_MIN} characters.`,
      );
    else add("description-length", "good", `The meta description is ${len} characters, within the ${DESCRIPTION_MIN}-${DESCRIPTION_MAX} range.`);
  }

  // Slug
  {
    const words = slug.split(/[-_\s/]+/).filter(Boolean);
    const folded = words.flatMap((w) => tokenize(w));
    const issues: string[] = [];
    let severity: FindingSeverity = "improvement";
    if (slug === "") {
      issues.push("it is empty");
      severity = "problem";
    } else {
      if (charLength(slug) > SLUG_MAX_LENGTH) issues.push(`it is ${charLength(slug)} characters long (aim for ${SLUG_MAX_LENGTH} or fewer)`);
      if (words.length > SLUG_MAX_WORDS) issues.push(`it has ${words.length} words (aim for ${SLUG_MAX_WORDS} or fewer)`);
      if (/^[\d\-_]+$/.test(slug)) issues.push("it contains only numbers");
      else if (folded.length > 0 && folded.every((w) => STOP_WORDS.has(w))) issues.push("it contains only stop words such as 'the' or 'and'");
      if (keywordSlugWords.length && !keywordSlugWords.every((w) => folded.includes(w))) issues.push(`it does not contain the focus keyword "${keywordLabel}"`);
    }
    if (issues.length)
      add(
        "slug-quality",
        severity,
        `The URL slug could be clearer: ${issues.join("; ")}.`,
        "Use a short, descriptive slug of a few lowercase words separated by hyphens. Add a redirect from the old URL if the page is already published.",
      );
    else add("slug-quality", "good", "The URL slug is short and descriptive.");
  }

  // Headings
  {
    const h1 = headings.filter((h) => h.level === 1).length;
    if (h1 > 0)
      add(
        "headings-h1",
        "problem",
        `The content contains ${plural(h1, "H1 heading")}. The page title is already the H1.`,
        "Change the H1 headings in the content to H2.",
      );
    else if (headings.length) add("headings-h1", "good", "The content has no extra H1 heading.");

    if (headings.length) {
      let prev = 1;
      const skips: string[] = [];
      for (const h of headings) {
        if (h.level > prev + 1) skips.push(`H${prev} → H${h.level} at "${h.text.trim().slice(0, 40)}"`);
        prev = h.level;
      }
      if (skips.length)
        add(
          "headings-order",
          "improvement",
          `Heading levels are skipped ${plural(skips.length, "time")}: ${skips.slice(0, 3).join(", ")}${skips.length > 3 ? ", …" : ""}.`,
          "Use heading levels in order (H2, then H3 inside it) without skipping a level.",
        );
      else add("headings-order", "good", "Heading levels are used in order.");
    }

    if (wordCount > 300) {
      if (headings.length === 0)
        add(
          "headings-none",
          "improvement",
          `The content has ${wordCount} words and no subheadings.`,
          "Break the text into sections with H2 subheadings so readers can scan it.",
        );
      else add("headings-none", "good", `The content uses ${plural(headings.length, "subheading")}.`);
    }
  }

  // Images
  if (images.length) {
    const missing = images.filter((i) => !i.alt?.trim()).length;
    if (missing)
      add(
        "images-alt",
        "improvement",
        `${missing} of ${plural(images.length, "image")} ${missing === 1 ? "has" : "have"} no alt text.`,
        "Describe each informative image in its alt text. Purely decorative images can keep empty alt text.",
      );
    else add("images-alt", "good", images.length === 1 ? "The image has alt text." : `All ${images.length} images have alt text.`);
  } else if (type === "post" && wordCount > 600) {
    add("images-none", "improvement", `The post has ${wordCount} words and no images.`, "Consider adding a relevant image, chart or screenshot with alt text.");
  }

  // Links
  if (!isListing) {
    const siteHost = input.siteHost ? normalizeHost(input.siteHost.replace(/:\d+$/, "")) : hostOf(input.url);
    let internal = 0;
    let external = 0;
    for (const l of links) {
      const kind = classifyLink(l.href ?? "", siteHost);
      if (kind === "internal") internal++;
      else if (kind === "external") external++;
    }
    if (internal === 0)
      add("links-internal", "improvement", "The content has no links to other pages on this site.", "Link to one or more related pages on your site.");
    else add("links-internal", "good", `The content has ${plural(internal, "internal link")}.`);
    if (external === 0)
      add("links-external", "improvement", "The content has no links to other websites.", "Where it helps readers, link to a relevant source on another site.");
    else add("links-external", "good", `The content has ${plural(external, "external link")}.`);
  }
  if (links.length) {
    const vague = links.filter((l) => {
      const t = (l.text ?? "")
        .trim()
        .toLowerCase()
        .replace(/[.!:]+$/, "");
      return t === "" || VAGUE_LINK_TEXT.has(t);
    }).length;
    if (vague)
      add(
        "links-empty-text",
        "improvement",
        `${vague} of ${plural(links.length, "link")} ${vague === 1 ? "has" : "have"} empty or vague text such as "click here".`,
        'Use link text that says where the link goes, for example "pricing plans" instead of "click here".',
      );
    else add("links-empty-text", "good", "All links have descriptive text.");
  }

  // Content length
  if (!isListing) {
    if (wordCount < 100)
      add(
        "content-length",
        "problem",
        `The content has ${plural(wordCount, "word")}, which is very little text.`,
        "Expand the content to at least 300 words, or merge it into a related page.",
      );
    else if (wordCount < 300)
      add(
        "content-length",
        "improvement",
        `The content has ${wordCount} words.`,
        "Consider expanding it to at least 300 words if the topic needs more explanation.",
      );
    else add("content-length", "good", `The content has ${wordCount} words.`);
  }

  // Focus keyword
  if (keyword.length) {
    const q = `"${keywordLabel}"`;
    const inTitle = findPhrase(tokenize(title), keyword) !== -1;
    add(
      "keyword-title",
      inTitle ? "good" : "improvement",
      inTitle ? `The SEO title contains the focus keyword ${q}.` : `The SEO title does not contain the focus keyword ${q}.`,
      inTitle ? undefined : "Use the focus keyword in the SEO title, preferably near the start.",
    );

    const inDesc = findPhrase(tokenize(description), keyword) !== -1;
    add(
      "keyword-description",
      inDesc ? "good" : "improvement",
      inDesc ? `The meta description contains the focus keyword ${q}.` : `The meta description does not contain the focus keyword ${q}.`,
      inDesc ? undefined : "Mention the focus keyword in the meta description.",
    );

    const introWords = Math.max(100, Math.ceil(textWords.length * 0.1));
    const pos = findPhrase(textWords, keyword);
    const inIntro = pos !== -1 && pos < introWords;
    add(
      "keyword-intro",
      inIntro ? "good" : "improvement",
      inIntro ? `The focus keyword ${q} appears in the introduction.` : `The focus keyword ${q} does not appear in the first ${introWords} words.`,
      inIntro ? undefined : "Mention the focus keyword in the first paragraph.",
    );

    const sub = headings.filter((h) => h.level >= 2);
    const inHeadings = sub.filter((h) => findPhrase(tokenize(h.text), keyword) !== -1).length;
    if (inHeadings) add("keyword-headings", "good", `The focus keyword ${q} appears in ${plural(inHeadings, "subheading")}.`);
    else
      add(
        "keyword-headings",
        "improvement",
        sub.length
          ? `${sub.length === 1 ? "The subheading does not contain" : `None of the ${sub.length} subheadings contain`} the focus keyword ${q}.`
          : `There are no subheadings containing the focus keyword ${q}.`,
        "Use the focus keyword or a close variant in at least one subheading.",
      );

    const slugWords = slug.split(/[-_\s/]+/).flatMap((w) => tokenize(w));
    const inSlug = keywordSlugWords.every((w) => slugWords.includes(w));
    add(
      "keyword-slug",
      inSlug ? "good" : "improvement",
      inSlug ? `The slug contains the focus keyword ${q}.` : `The slug does not contain the focus keyword ${q}.`,
      inSlug ? undefined : "Include the focus keyword words in the slug and add a redirect from the old URL if the page is published.",
    );

    if (textWords.length) {
      // Density counts every word of each occurrence: 2 occurrences of a 2-word keyword in 400 words = 1%.
      const occurrences = countPhrase(textWords, keyword);
      const density = round(((occurrences * keyword.length) / textWords.length) * 100, 2);
      const stats = `The focus keyword ${q} appears ${plural(occurrences, "time")} in ${plural(textWords.length, "word")} (${density}% density).`;
      if (density > KEYWORD_DENSITY_MAX)
        add(
          "keyword-density",
          "problem",
          `${stats} Above ${KEYWORD_DENSITY_MAX}% reads as keyword stuffing.`,
          "Replace some occurrences with synonyms or pronouns and write for readers first.",
        );
      else if (density < KEYWORD_DENSITY_MIN)
        add(
          "keyword-density",
          "improvement",
          `${stats} That is below ${KEYWORD_DENSITY_MIN}%.`,
          "Mention the focus keyword a few more times where it fits naturally.",
        );
      else add("keyword-density", "good", stats);
    }
  }

  // Duplicates across the site
  if (input.duplicates) {
    const t = Math.max(0, Math.floor(input.duplicates.titles));
    if (title !== "") {
      if (t > 0)
        add(
          "duplicate-title",
          "problem",
          `${plural(t, "other entry", "other entries")} on this site ${t === 1 ? "uses" : "use"} the same SEO title.`,
          "Give this page a unique SEO title.",
        );
      else add("duplicate-title", "good", "The SEO title is unique on this site.");
    }
    const d = Math.max(0, Math.floor(input.duplicates.descriptions));
    if (description !== "") {
      if (d > 0)
        add(
          "duplicate-description",
          "problem",
          `${plural(d, "other entry", "other entries")} on this site ${d === 1 ? "uses" : "use"} the same meta description.`,
          "Write a unique meta description for this page.",
        );
      else add("duplicate-description", "good", "The meta description is unique on this site.");
    }
  }

  // Readability (English only)
  const read = readability(input.text ?? "");
  if (read.longSentencesRatio !== null) {
    const pct = Math.round(read.longSentencesRatio * 100);
    if (read.longSentencesRatio > LONG_SENTENCES_MAX_RATIO)
      add(
        "readability-sentences",
        "improvement",
        `${pct}% of sentences have more than ${LONG_SENTENCE_WORDS} words (recommended: at most ${LONG_SENTENCES_MAX_RATIO * 100}%).`,
        "Split long sentences into shorter ones.",
      );
    else add("readability-sentences", "good", `${pct}% of sentences have more than ${LONG_SENTENCE_WORDS} words.`);
  }

  return { score: scoreFindings(findings), findings, readability: read };
}

/** See CHECK_WEIGHTS for the formula. Unknown ids weigh 1. */
export function scoreFindings(findings: readonly SeoFinding[]): number {
  let total = 0;
  let earned = 0;
  for (const f of findings) {
    const w = CHECK_WEIGHTS[f.id] ?? 1;
    total += w;
    earned += w * SEVERITY_VALUE[f.severity];
  }
  return total === 0 ? 100 : Math.round((100 * earned) / total);
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
