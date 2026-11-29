/** URL slug: lowercase ASCII letters, digits and single hyphens. Accents are folded, everything else is dropped. */
export function slugify(input: string, maxLength = 80): string {
  const slug = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
  return slug;
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
