import { getLanguageFallbacks } from "./core/languages";

// Replaced at build time with a list of available translation languages.
declare const PAGEFIND_TRANSLATION_LANGUAGES: string[];

/**
 * Get the language of the translation file matching a language code, if any,
 * e.g. `fr` for `fr-CA`.
 */
export function getTranslationLanguage(langCode: string): string | undefined {
  return getLanguageFallbacks(langCode).find((lang) =>
    PAGEFIND_TRANSLATION_LANGUAGES.includes(lang),
  );
}
