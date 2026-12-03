import type { TranslationFile } from "./types";
import { addTranslations } from "./core/translations";

// @ts-expect-error - glob import handled by esbuild-plugin-import-glob
import * as translationFiles from "../translations/*.json";

const filenames = translationFiles.filenames as string[];
const contents = translationFiles.default as TranslationFile[];

for (let i = 0; i < filenames.length; i++) {
  const match = filenames[i].match(/([^\/]+)\.json$/);
  if (!match) continue;
  addTranslations(match[1], contents[i]);
}
