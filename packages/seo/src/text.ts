/** Text helpers shared by the analyzer and the slug tools. Deterministic and locale-independent. */

// Letters that NFKD does not decompose into base letter + combining mark.
const SPECIAL_FOLDS: Record<string, string> = {
  ß: "ss",
  ẞ: "ss",
  æ: "ae",
  Æ: "ae",
  œ: "oe",
  Œ: "oe",
  ø: "o",
  Ø: "o",
  đ: "d",
  Đ: "d",
  ł: "l",
  Ł: "l",
  þ: "th",
  Þ: "th",
  ð: "d",
  Ð: "d",
  ı: "i",
};

/** Lowercases and removes accents: "Crème Brûlée" -> "creme brulee". */
export function foldText(s: string): string {
  return s
    .replace(/[ßẞæÆœŒøØđĐłŁþÞðÐı]/g, (c) => SPECIAL_FOLDS[c] ?? c)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

const WORD = /[\p{L}\p{N}]+(?:['\u2019][\p{L}\p{N}]+)*/gu;

/** Words of a text, folded (lowercase, no accents). */
export function tokenize(s: string): string[] {
  return foldText(s).match(WORD) ?? [];
}

/** Length in user-visible code points (an emoji or accented letter counts once when precomposed). */
export const charLength = (s: string): number => [...s].length;

/** Common English function words. Used to clean slugs and to recognise English text. */
export const STOP_WORDS: ReadonlySet<string> = new Set(
  (
    "a about above after again against all am an and any are as at be because been before being below between both but by " +
    "can could did do does doing down during each few for from further had has have having he her here hers herself him " +
    "himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other " +
    "our ours ourselves out over own same she should so some such than that the their theirs them themselves then there " +
    "these they this those through to too under until up very was we were what when where which while who whom why will " +
    "with would you your yours yourself yourselves"
  ).split(" "),
);

/**
 * Index of the first occurrence of `needle` as a contiguous run of whole words inside `haystack`, or -1.
 * Both arguments are token arrays from `tokenize`, so matching is case- and accent-insensitive.
 */
export function findPhrase(haystack: readonly string[], needle: readonly string[], from = 0): number {
  if (needle.length === 0) return -1;
  outer: for (let i = from; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** Number of non-overlapping occurrences of the phrase. */
export function countPhrase(haystack: readonly string[], needle: readonly string[]): number {
  let n = 0;
  for (let i = findPhrase(haystack, needle); i !== -1; i = findPhrase(haystack, needle, i + needle.length)) n++;
  return n;
}

/** Lowercase ASCII words for slugs ("Crème brûlée, 2026!" -> ["creme", "brulee", "2026"]). */
export const asciiWords = (s: string): string[] => foldText(s).match(/[a-z0-9]+/g) ?? [];
