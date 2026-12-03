import { parse as parseBCP47 } from "bcp-47";

/**
 * Get a language code and its fallbacks from the most specific to the least
 * specific. Uses BCP-47 parsing with fallback chain:
 * 1. language-script-region (e.g., zh-Hans-CN)
 * 2. language-region (e.g., en-US)
 * 3. language (e.g., en)
 */
export function getLanguageFallbacks(langCode: string): string[] {
  const parsed = parseBCP47(langCode.toLowerCase());

  const keys: string[] = [];
  if (parsed.language && parsed.script && parsed.region) {
    keys.push(`${parsed.language}-${parsed.script}-${parsed.region}`);
  }
  if (parsed.language && parsed.region) {
    keys.push(`${parsed.language}-${parsed.region}`);
  }
  if (parsed.language) {
    keys.push(parsed.language);
  }

  return keys;
}
