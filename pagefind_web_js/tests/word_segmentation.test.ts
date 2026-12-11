import test from "ava";

import { PagefindInstance } from "../lib/coupled_search.js";

Object.assign(globalThis, { pagefind_version: "0.0.0", wasm_bindgen: {} });

test.serial("a presegmented Chinese phrase keeps its word boundaries", async (t) => {
  const originalSegmenter = Intl.Segmenter;
  // Simulate browsers whose Chinese word segmenter returns individual characters.
  Intl.Segmenter = class extends originalSegmenter {
    segment(input: string) {
      if (this.resolvedOptions().granularity !== "word") {
        return super.segment(input);
      }
      const graphemes = new originalSegmenter("zh", { granularity: "grapheme" });
      return graphemes.segment(input);
    }
  };
  try {
    const instance = new PagefindInstance();
    instance.loadedLanguage = "zh-CN";
    instance.raw_ptr = 1;

    const requestedTerms: string[] = [];
    const searches: Array<[string, boolean]> = [];
    instance.backend = {
      request_indexes: (_ptr: number, term: string) => {
        requestedTerms.push(term);
        return "[]";
      },
      request_filter_indexes: () => "[]",
      search: (
        _ptr: number,
        term: string,
        _originalTerm: string,
        _filters: string,
        _sort: string,
        exact: boolean,
      ) => {
        searches.push([term, exact]);
        return JSON.stringify({ results: [], unfiltered_total: 0 });
      },
    };

    const phrase = '"免费 电影"';
    await instance.search(phrase);
    await instance.options({ wordSegmentation: false });
    await instance.preload(phrase);
    await instance.search(phrase);
    await instance.options({ wordSegmentation: true });
    await instance.search(phrase);

    t.deepEqual(requestedTerms, [
      "免 费 电 影",
      "免费 电影",
      "免费 电影",
      "免 费 电 影",
    ]);
    t.deepEqual(searches, [
      ["免 费 电 影", true],
      ["免费 电影", true],
      ["免 费 电 影", true],
    ]);
  } finally {
    Intl.Segmenter = originalSegmenter;
  }
});
