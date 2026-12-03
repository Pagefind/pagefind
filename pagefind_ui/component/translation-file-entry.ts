// Type-only entry point for the translation files exported individually, as
// TypeScript can't infer the expected `TranslationFile` from the JSON imports.

import type { TranslationFile } from "./types";

declare const translations: TranslationFile;
export default translations;
