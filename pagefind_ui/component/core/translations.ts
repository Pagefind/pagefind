import type {
  TranslationStrings,
  TranslationFile,
  TextDirection,
} from "../types";

import en from "../../translations/en.json";
import { getLanguageFallbacks } from "./languages";

const translations: Record<string, TranslationStrings> = {};

/**
 * Add or replace translations for a specific language.
 */
export function addTranslations(lang: string, file: TranslationFile): void {
  const key = lang.toLowerCase();
  translations[key] = {
    language: key,
    direction: file.direction === "rtl" ? "rtl" : "ltr",
    ...file.strings,
  };
}

// English is always available as fallback language.
addTranslations("en", en as TranslationFile);

/**
 * Get translations for a given language code.
 * Uses the first registered language from `getLanguageFallbacks()` or English.
 */
export function getTranslations(langCode?: string): TranslationStrings {
  if (!langCode) {
    return translations["en"];
  }

  for (const key of getLanguageFallbacks(langCode)) {
    if (translations[key]) {
      return translations[key];
    }
  }

  return translations["en"];
}

/**
 * Interpolate placeholders in a translation string.
 * Placeholders are in the format [PLACEHOLDER_NAME].
 */
export function interpolate(
  str: string | undefined,
  replacements: Record<string, string | number> = {},
  locale?: string,
): string {
  if (!str) return "";

  let result = str;
  for (const [placeholder, value] of Object.entries(replacements)) {
    const display =
      typeof value === "number" && locale
        ? new Intl.NumberFormat(locale).format(value)
        : String(value);
    result = result.replace(
      new RegExp(`\\[${placeholder}\\]`, "g"),
      display,
    );
  }
  return result;
}
