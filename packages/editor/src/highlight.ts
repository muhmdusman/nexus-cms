import { common, createLowlight } from "lowlight";

/**
 * The single lowlight instance (highlight.js "common" languages) shared by the editor's code blocks and
 * the server-side renderer, so both agree on which languages are highlighted.
 */
export const lowlight = createLowlight(common);

/** True if `language` (a name or alias) is registered with the shared lowlight instance. */
export function isHighlightLanguage(language: string): boolean {
  try {
    return lowlight.registered(language);
  } catch {
    return false;
  }
}
