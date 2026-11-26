declare var wasm_bindgen: any;
declare var pagefind_version: string;

import type * as internal from "pagefindWebInternal";

import gunzip from "./gz.js";
import { build_excerpt, calculate_excerpt_region } from "./excerpt";
import { calculate_sub_results } from "./sub_results.js";

const asyncSleep = async (ms = 100) => {
  return new Promise((r) => setTimeout(r, ms));
};

const normalizeDiacritics = (str: string): string => {
  // e.g. "café" -> "cafe"
  // Kana voiced/semi-voiced sound marks distinguish words and must be kept
  const stripped = str.normalize("NFD").replace(/(?![\u3099\u309A])\p{M}/gu, "");
  // Recompose when kana voiced/semi-voiced sound marks survived
  return /[\u3099\u309A]/.test(stripped) ? stripped.normalize("NFC") : stripped;
};

// Environment detection
const isBrowser = () =>
  typeof window !== "undefined" && typeof document !== "undefined";

// Languages that need non-whitespace segmentation.
const needsWordSegmentation = (lang: string | null): boolean => {
  if (!lang) return false;
  const primaryLang = lang.split("-")[0].toLowerCase();
  return ["zh", "ja", "th"].includes(primaryLang);
};

type PreparedSearch =
  | { done: PagefindSearchResults | null }
  | {
      term: string;
      originalTerm: string;
      filter_only: boolean;
      exact_search: boolean;
      filter_list: string;
      sort_list: string;
      start: number;
      log: (str: string) => void;
    };

export class PagefindInstance {
  backend: any;
  decoder: TextDecoder;
  wasm: any;

  basePath: string;
  baseUrl: string;
  primary: boolean;
  indexWeight: number;
  excerptLength: number;
  excerptEllipsis: string;
  mergeFilter: Object;
  ranking?: PagefindRankingWeights;
  highlightParam: string | null;
  exactDiacritics: boolean;
  metaCacheTag: string | null;

  loaded_chunks: Record<string, Promise<void>>;
  loaded_filters: Record<string, Promise<void>>;
  loaded_fragments: Record<string, Promise<PagefindSearchFragment>>;
  loaded_fragment_groups: Record<string, Promise<Record<string, PagefindSearchFragment>>>;

  private fetchQueue: Array<{ resolve: (response: Response) => void; reject: (error: any) => void; input: RequestInfo | URL }> = [];
  private activeFetches: number = 0;
  private maxConcurrentFetches: number = 100;

  raw_ptr: number | null;
  initError: Error | null;
  searchMeta: any;
  languages: Record<string, internal.PagefindEntryLanguage> | null;
  loadedLanguage?: string;
  includeCharacters?: string[];

  version: string;
  loadedVersion?: string;

  constructor(opts: PagefindIndexOptions = {}) {
    this.version = pagefind_version;
    this.backend = wasm_bindgen;

    this.decoder = new TextDecoder("utf-8");
    this.wasm = null;

    let basePath = opts.basePath || "/pagefind/";
    let primary = opts.primary || false;

    if (primary && !opts.basePath && isBrowser()) {
      basePath = this.initPrimaryBasePath(basePath);
    }
    if (/[^\/]$/.test(basePath)) {
      basePath = `${basePath}/`;
    }
    if (
      isBrowser() &&
      window?.location?.origin &&
      basePath.startsWith(window.location.origin)
    ) {
      basePath = basePath.replace(window.location.origin, "");
    }

    this.basePath = basePath;
    this.baseUrl = opts.baseUrl || this.getDefaultBaseUrl(basePath);
    if (!/^(\/|https?:\/\/)/.test(this.baseUrl)) {
      this.baseUrl = `/${this.baseUrl}`;
    }

    this.primary = primary;
    this.indexWeight = opts.indexWeight ?? 1;
    this.excerptLength = opts.excerptLength ?? 30;
    this.excerptEllipsis = opts.excerptEllipsis ?? "";
    this.mergeFilter = opts.mergeFilter ?? {};
    this.ranking = opts.ranking;
    this.highlightParam = opts.highlightParam ?? null;
    this.exactDiacritics = opts.exactDiacritics ?? false;
    this.metaCacheTag = opts.metaCacheTag ?? null;

    this.loaded_chunks = {};
    this.loaded_filters = {};
    this.loaded_fragments = {};
    this.loaded_fragment_groups = {};

    this.raw_ptr = null;
    this.initError = null;
    this.searchMeta = null;
    this.languages = null;
  }

  private throttledFetch(input: RequestInfo | URL): Promise<Response> {
    return new Promise<Response>((resolve, reject) => {
      this.fetchQueue.push({ resolve, reject, input });
      this.dequeueNextFetch();
    });
  }

  private dequeueNextFetch() {
    while (this.fetchQueue.length > 0 && this.activeFetches < this.maxConcurrentFetches) {
      const next = this.fetchQueue.shift()!;
      this.activeFetches++;
      this.performFetch(next);
    }
  }

  private async performFetch(queued: { resolve: (response: Response) => void; reject: (error: any) => void; input: RequestInfo | URL }) {
    try {
      const response = await fetch(queued.input);
      if (!response.ok) {
        throw new Error(`${response.status} fetching ${queued.input}`);
      }
      queued.resolve(response);
    } catch (error) {
      queued.reject(error);
    } finally {
      this.activeFetches--;
      this.dequeueNextFetch();
    }
  }

  private initPrimaryBasePath(basePath: string): string {
    if (typeof import.meta.url !== "undefined") {
      let derivedBasePath = import.meta.url.match(/^(.*\/)pagefind.js.*$/)?.[1];
      if (derivedBasePath) {
        return derivedBasePath;
      } else {
        console.warn(
          [
            "Pagefind couldn't determine the base of the bundle from the import path. Falling back to the default.",
            "Set a basePath option when initialising Pagefind to ignore this message.",
          ].join("\n"),
        );
      }
    }
    return basePath;
  }

  private getDefaultBaseUrl(basePath: string): string {
    let default_base = basePath.match(/^(.*\/)_?pagefind/)?.[1];
    return default_base || "/";
  }

  async options(options: PagefindIndexOptions) {
    const opts = [
      "baseUrl",
      "indexWeight",
      "excerptLength",
      "excerptEllipsis",
      "mergeFilter",
      "highlightParam",
      "ranking",
      "exactDiacritics",
      "metaCacheTag",
    ];
    for (const [k, v] of Object.entries(options)) {
      if (k === "mergeFilter") {
        let filters = this.stringifyFilters(v);
        let ptr = await this.getPtr();
        this.raw_ptr = this.backend.add_synthetic_filter(ptr, filters);
      } else if (k === "ranking") {
        await this.set_ranking(options.ranking);
      } else if (opts.includes(k)) {
        if (k === "baseUrl" && typeof v === "string") this.baseUrl = v;
        if (k === "indexWeight" && typeof v === "number") this.indexWeight = v;
        if (k === "excerptLength" && typeof v === "number")
          this.excerptLength = v;
        if (k === "excerptEllipsis" && typeof v === "string")
          this.excerptEllipsis = v;
        if (k === "mergeFilter" && typeof v === "object") this.mergeFilter = v;
        if (k === "highlightParam" && typeof v === "string")
          this.highlightParam = v;
        if (k === "exactDiacritics" && typeof v === "boolean")
          this.exactDiacritics = v;
        if (k === "metaCacheTag" && typeof v === "string")
          this.metaCacheTag = v;
      } else if (!["basePath"].includes(k)) {
        console.warn(
          `Unknown Pagefind option ${k}. Allowed options: [${opts.join(", ")}]`,
        );
      }
    }
  }

  async enterPlaygroundMode() {
    let ptr = await this.getPtr();
    this.raw_ptr = this.backend.enter_playground_mode(ptr);
  }

  decompress(data: Uint8Array, file = "unknown file") {
    if (this.decoder.decode(data.slice(0, 12)) === "pagefind_dcd") {
      // File is already decompressed
      return data.slice(12);
    }
    data = gunzip(data);
    if (this.decoder.decode(data.slice(0, 12)) !== "pagefind_dcd") {
      // Decompressed file does not have the correct signature
      console.error(
        `Decompressing ${file} appears to have failed: Missing signature`,
      );
      return data;
    }
    return data.slice(12);
  }

  async set_ranking(ranking?: PagefindRankingWeights) {
    if (!ranking) return;

    let rankingWeights = {
      term_similarity: ranking.termSimilarity ?? null,
      page_length: ranking.pageLength ?? null,
      term_saturation: ranking.termSaturation ?? null,
      term_frequency: ranking.termFrequency ?? null,
      diacritic_similarity: ranking.diacriticSimilarity ?? null,
      meta_weights: ranking.metaWeights ?? null,
    };
    let ptr = await this.getPtr();
    this.raw_ptr = this.backend.set_ranking_weights(
      ptr,
      JSON.stringify(rankingWeights),
    );
  }

  async init(language: string, opts: { load_wasm: boolean }) {
    try {
      await this.loadEntry();
      let index = this.findIndex(language);
      let lang_wasm = index.wasm ? index.wasm : "unknown";
      this.loadedLanguage = language;

      let resources = [this.loadMeta(index.hash)];
      if (opts.load_wasm === true) {
        resources.push(this.loadWasm(lang_wasm));
      }
      await Promise.all(resources);
      this.raw_ptr = this.backend.init_pagefind(new Uint8Array(this.searchMeta));

      if (Object.keys(this.mergeFilter)?.length) {
        let filters = this.stringifyFilters(this.mergeFilter);
        let ptr = await this.getPtr();
        this.raw_ptr = this.backend.add_synthetic_filter(ptr, filters);
      }
      if (this.ranking) {
        await this.set_ranking(this.ranking);
      }
    } catch (e) {
      this.initError = e instanceof Error ? e : new Error(String(e));
      throw e;
    }
  }

  async loadEntry() {
    try {
      // We always load a fresh copy of the entry metadata,
      // as it ensures we don't try to load an old build's chunks,
      let entryUrl = `${this.basePath}pagefind-entry.json`;
      if (this.metaCacheTag !== null) {
        entryUrl += `?ts=${this.metaCacheTag}`;
      } else {
        entryUrl += `?ts=${Date.now()}`;
      }
      let entry_response = await this.throttledFetch(entryUrl);
      let entry_json =
        (await entry_response.json()) as internal.PagefindEntryJson;
      this.languages = entry_json.languages;
      this.loadedVersion = entry_json.version;
      this.includeCharacters = entry_json.include_characters ?? [];
      if (entry_json.version !== this.version) {
        if (this.primary) {
          console.warn(
            [
              "Pagefind JS version doesn't match the version in your search index.",
              `Pagefind JS: ${this.version}. Pagefind index: ${entry_json.version}`,
              "If you upgraded Pagefind recently, you likely have a cached pagefind.js file.",
              "If you encounter any search errors, try clearing your cache.",
            ].join("\n"),
          );
        } else {
          console.warn(
            [
              "Merging a Pagefind index from a different version than the main Pagefind instance.",
              `Main Pagefind JS: ${this.version}. Merged index (${this.basePath}): ${entry_json.version}`,
              "If you encounter any search errors, make sure that both sites are running the same version of Pagefind.",
            ].join("\n"),
          );
        }
      }
    } catch (e) {
      console.error(`Failed to load Pagefind metadata:\n${e?.toString()}`);
      throw new Error("Failed to load Pagefind metadata");
    }
  }

  findIndex(language: string) {
    if (this.languages) {
      let index = this.languages[language];
      if (index) return index;

      index = this.languages[language.split("-")[0]];
      if (index) return index;

      let topLang = Object.values(this.languages).sort(
        (a, b) => b.page_count - a.page_count,
      );
      if (topLang[0]) return topLang[0];
    }

    throw new Error("Pagefind Error: No language indexes found.");
  }

  async loadMeta(index: string) {
    try {
      let compressed_resp = await this.throttledFetch(
        `${this.basePath}pagefind.${index}.pf_meta`,
      );
      let compressed_meta = await compressed_resp.arrayBuffer();
      this.searchMeta = this.decompress(
        new Uint8Array(compressed_meta),
        "Pagefind metadata",
      );
    } catch (e) {
      console.error(`Failed to load the meta index:\n${e?.toString()}`);
    }
  }

  async loadWasm(language: string) {
    try {
      const wasm_url = `${this.basePath}wasm.${language}.pagefind`;
      let compressed_resp = await this.throttledFetch(wasm_url);
      let compressed_wasm = await compressed_resp.arrayBuffer();
      const final_wasm = this.decompress(
        new Uint8Array(compressed_wasm),
        "Pagefind WebAssembly",
      );
      if (!final_wasm) {
        throw new Error("No WASM after decompression");
      }
      this.wasm = await this.backend({ module_or_path: final_wasm });
    } catch (e) {
      console.error(`Failed to load the Pagefind WASM:\n${e?.toString()}`);
      throw new Error(`Failed to load the Pagefind WASM:\n${e?.toString()}`);
    }
  }

  async _loadGenericChunk(url: string, method: string) {
    try {
      let compressed_resp = await this.throttledFetch(url);
      let compressed_chunk = await compressed_resp.arrayBuffer();
      let chunk = this.decompress(new Uint8Array(compressed_chunk), url);

      let ptr = await this.getPtr();
      this.raw_ptr = this.backend[method](ptr, chunk);
    } catch (e) {
      console.error(`Failed to load the index chunk ${url}:\n${e?.toString()}`);
      throw e;
    }
  }

  // Failed loads are evicted from the cache so that a later search retries them
  private cachedLoad<T>(
    cache: Record<string, Promise<T>>,
    hash: string,
    load: () => Promise<T>,
  ): Promise<T> {
    if (!cache[hash]) {
      cache[hash] = load().catch((e) => {
        delete cache[hash];
        throw e;
      });
    }
    return cache[hash];
  }

  async loadChunk(hash: string) {
    await this.cachedLoad(this.loaded_chunks, hash, () =>
      this._loadGenericChunk(
        `${this.basePath}index/${hash}.pf_index`,
        "load_index_chunk",
      ),
    ).catch(() => {});
  }

  async loadFilterChunk(hash: string) {
    await this.cachedLoad(this.loaded_filters, hash, () =>
      this._loadGenericChunk(
        `${this.basePath}filter/${hash}.pf_filter`,
        "load_filter_chunk",
      ),
    ).catch(() => {});
  }

  private async _loadFragmentGroup(
    groupHash: string,
  ): Promise<Record<string, PagefindSearchFragment>> {
    return this.cachedLoad(this.loaded_fragment_groups, groupHash, async () => {
      let compressed_resp = await this.throttledFetch(
        `${this.basePath}fragment/${groupHash}.pf_fragment`,
      );
      let compressed_fragment = await compressed_resp.arrayBuffer();
      let fragment = this.decompress(
        new Uint8Array(compressed_fragment),
        `Fragment group ${groupHash}`,
      );
      return JSON.parse(new TextDecoder().decode(fragment));
    });
  }

  async _loadFragment(hash: string, groupHash: string = "") {
    if (groupHash) {
      let group = await this._loadFragmentGroup(groupHash);
      return group[hash];
    } else {
      let compressed_resp = await this.throttledFetch(
        `${this.basePath}fragment/${hash}.pf_fragment`,
      );
      let compressed_fragment = await compressed_resp.arrayBuffer();
      let fragment = this.decompress(
        new Uint8Array(compressed_fragment),
        `Fragment ${hash}`,
      );
      return JSON.parse(new TextDecoder().decode(fragment));
    }
  }

  async loadFragment(
    hash: string,
    groupHash: string = "",
    weighted_locations: PagefindWordLocation[] = [],
    search_term: string,
  ) {
    let fragment = (await this.cachedLoad(this.loaded_fragments, hash, () =>
      this._loadFragment(hash, groupHash),
    )) as PagefindSearchFragment & {
      raw_content: string;
      raw_url: string;
    };
    fragment.weighted_locations = weighted_locations;
    fragment.locations = weighted_locations.map((l) => l.location);

    if (!fragment.raw_content) {
      fragment.raw_content = fragment.content
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      fragment.content = fragment.content.replace(/\u200B/g, "");
    }
    if (!fragment.raw_url) {
      fragment.raw_url = fragment.url;
    }
    fragment.url = this.processedUrl(fragment.raw_url, search_term);

    const excerpt_start = calculate_excerpt_region(
      weighted_locations,
      this.excerptLength,
    );
    const excerpts = build_excerpt(
      fragment.raw_content,
      excerpt_start,
      this.excerptLength,
      fragment.locations,
      undefined,
      undefined,
      this.excerptEllipsis,
    );
    fragment.excerpt = excerpts.excerpt;
    fragment.plain_excerpt = excerpts.plain_excerpt;

    fragment.sub_results = calculate_sub_results(
      fragment,
      this.excerptLength,
      this.excerptEllipsis,
    );

    return fragment;
  }

  fullUrl(raw: string) {
    // Avoid processing absolute URLs
    if (/^(https?:)?\/\//.test(raw)) {
      return raw;
    }
    return `${this.baseUrl}/${raw}`
      .replace(/\/+/g, "/")
      .replace(/^(https?:\/)/, "$1/");
  }

  processedUrl(url: string, search_term: string) {
    const normalized = this.fullUrl(url);
    if (this.highlightParam === null) {
      return normalized;
    }
    let individual_terms = search_term.split(/\s+/);
    try {
      // This will error is it is not a FQDN
      let processed = new URL(normalized);
      for (const term of individual_terms) {
        processed.searchParams.append(this.highlightParam, term);
      }
      return processed.toString();
    } catch (e) {
      try {
        let processed = new URL(`https://example.com${normalized}`);
        for (const term of individual_terms) {
          processed.searchParams.append(this.highlightParam, term);
        }
        return processed.toString().replace(/^https:\/\/example\.com/, "");
      } catch (e) {
        return normalized;
      }
    }
  }

  async getPtr() {
    while (this.raw_ptr === null) {
      if (this.initError) {
        throw this.initError;
      }
      await asyncSleep(50);
    }
    if (!this.raw_ptr) {
      console.error("Pagefind: WASM Error (No pointer)");
      throw new Error("Pagefind: WASM Error (No pointer)");
    }
    return this.raw_ptr;
  }

  stringifyFilters(obj = {}) {
    return JSON.stringify(obj);
  }

  stringifySorts(obj = {}) {
    let sorts = Object.entries(obj);
    // We currently only support one sort directive,
    // so we'll grab the first sort provided in the object.
    for (let [sort, direction] of sorts) {
      if (sorts.length > 1) {
        console.warn(
          `Pagefind was provided multiple sort options in this search, but can only operate on one. Using the ${sort} sort.`,
        );
      }
      if (direction !== "asc" && direction !== "desc") {
        console.warn(
          `Pagefind was provided a sort with unknown direction ${direction}. Supported: [asc, desc]`,
        );
      }
      return `${sort}:${direction}`;
    }

    return ``;
  }

  async filters() {
    let ptr = await this.getPtr();

    let filters = this.backend.request_all_filter_indexes(ptr) as string;
    let filter_array = JSON.parse(filters);
    if (Array.isArray(filter_array)) {
      let filter_chunks = filter_array
        .filter((v) => v)
        .map((chunk) => this.loadFilterChunk(chunk));
      await Promise.all([...filter_chunks]);
    }

    // pointer may have updated from the loadChunk calls
    ptr = await this.getPtr();

    let results = this.backend.filters(ptr) as string;
    return JSON.parse(results) as PagefindFilterCounts;
  }

  async preload(term: string, options: PagefindSearchOptions = {}) {
    await this.search(term, {
      ...options,
      preload: true,
    });
  }

  // Normalizes the term and loads the chunks it needs; returns `done` when
  // there is nothing left to search.
  async prepareSearch(
    term: string,
    options: PagefindSearchOptions,
  ): Promise<PreparedSearch> {
    options = {
      verbose: false,
      filters: {},
      sort: {},
      ...options,
    };
    const log = (str: string) => {
      if (options.verbose) console.log(str);
    };
    log(`Starting search on ${this.basePath}`);
    let start = Date.now();
    let ptr = await this.getPtr();
    let filter_only = term === null;
    term = term ?? "";
    let exact_search = /^\s*".+"\s*$/.test(term);
    if (exact_search) {
      log(`Running an exact search`);
    }

    let trueLanguage: string | null = null;
    try {
      trueLanguage = Intl.getCanonicalLocales(this.loadedLanguage)[0];
    } catch (err) {
      // Loaded language is not valid
    }
    const term_chunks: string[] = [];

    if (trueLanguage && typeof Intl.Segmenter !== "undefined") {
      const graphemeSegmenter = new Intl.Segmenter(trueLanguage, {
        granularity: "grapheme",
      });

      if (needsWordSegmentation(trueLanguage)) {
        // CJK languages: segment by word first, then by grapheme
        const wordSegmenter = new Intl.Segmenter(trueLanguage, {
          granularity: "word",
        });

        for (const { segment: word } of wordSegmenter.segment(term)) {
          const wordChunks: string[] = [];
          for (const { segment: grapheme } of graphemeSegmenter.segment(word)) {
            if (this.includeCharacters?.includes(grapheme)) {
              wordChunks.push(grapheme);
            } else if (
              !/^\p{Pd}|\p{Pe}|\p{Pf}|\p{Pi}|\p{Po}|\p{Ps}$/u.test(grapheme)
            ) {
              wordChunks.push(grapheme.toLocaleLowerCase());
            }
          }

          if (wordChunks.length > 0) {
            term_chunks.push(wordChunks.join(""));
          }
        }
        term = term_chunks
          .join(" ")
          .replace(/\s{2,}/g, " ")
          .trim();
      } else {
        // Non-CJK languages: use grapheme segmentation only (preserves compound words)
        for (const { segment: grapheme } of graphemeSegmenter.segment(term)) {
          if (this.includeCharacters?.includes(grapheme)) {
            term_chunks.push(grapheme);
          } else if (
            !/^\p{Pd}|\p{Pe}|\p{Pf}|\p{Pi}|\p{Po}|\p{Ps}$/u.test(grapheme)
          ) {
            term_chunks.push(grapheme.toLocaleLowerCase());
          }
        }
        term = term_chunks
          .join("")
          .replace(/\s{2,}/g, " ")
          .trim();
      }
    } else {
      for (const char of term) {
        if (this.includeCharacters?.includes(char)) {
          term_chunks.push(char);
        } else if (!/^\p{Pd}|\p{Pe}|\p{Pf}|\p{Pi}|\p{Po}|\p{Ps}$/u.test(char)) {
          term_chunks.push(char.toLocaleLowerCase());
        }
      }
      term = term_chunks
        .join("")
        .replace(/\s{2,}/g, " ")
        .trim();
    }

    const termPairs = term
      .split(" ")
      .map((original) => [original, normalizeDiacritics(original)])
      .filter(([, normalized]) => normalized.length);
    const originalTerm = termPairs.map(([original]) => original).join(" ");
    term = termPairs.map(([, normalized]) => normalized).join(" ");
    log(`Normalized search term to ${term}`);

    if (!term?.length && !filter_only) {
      const done: PagefindSearchResults = {
        results: [],
        unfilteredResultCount: 0,
        filters: {},
        totalFilters: {},
        timings: {
          preload: Date.now() - start,
          search: Date.now() - start,
          total: Date.now() - start,
        },
      };
      return { done };
    }

    let sort_list = this.stringifySorts(options.sort);
    log(`Stringified sort to ${sort_list}`);

    const filter_list = this.stringifyFilters(options.filters);
    log(`Stringified filters to ${filter_list}`);

    let index_resp = this.backend.request_indexes(ptr, term) as string;
    let index_array: string[] = JSON.parse(index_resp);
    let filter_resp = this.backend.request_filter_indexes(
      ptr,
      filter_list,
    ) as string;
    let filter_array: string[] = JSON.parse(filter_resp);

    let chunks = index_array
      .filter((v) => v)
      .map((chunk) => this.loadChunk(chunk));
    let filter_chunks = filter_array
      .filter((v) => v)
      .map((chunk) => this.loadFilterChunk(chunk));
    await Promise.all([...chunks, ...filter_chunks]);
    log(`Loaded necessary chunks to run search`);

    if (options.preload) {
      log(`Preload — bailing out of search operation now.`);
      return { done: null };
    }

    return {
      term,
      originalTerm,
      filter_only,
      exact_search,
      filter_list,
      sort_list,
      start,
      log,
    };
  }

  // This index's share of the statistics a merged search scores with.
  async termStats(
    search: PreparedSearch,
  ): Promise<{ term: string; stats: string } | null> {
    if ("done" in search || search.filter_only || search.exact_search) {
      return null;
    }
    const ptr = await this.getPtr();
    const stats = this.backend.term_stats(
      ptr,
      search.term,
      search.originalTerm,
      this.exactDiacritics,
    ) as string;
    return { term: search.term, stats };
  }

  async search(
    term: string,
    options: PagefindSearchOptions = {},
  ): Promise<PagefindSearchResults | null> {
    return this.runSearch(await this.prepareSearch(term, options));
  }

  async runSearch(
    search: PreparedSearch,
    combinedStats: string = "",
  ): Promise<PagefindSearchResults | null> {
    if ("done" in search) return search.done;
    const {
      term,
      originalTerm,
      exact_search,
      filter_list,
      sort_list,
      start,
      log,
    } = search;

    // pointer may have updated from the loadChunk calls
    const ptr = await this.getPtr();
    let searchStart = Date.now();
    let result = this.backend.search(
      ptr,
      term,
      originalTerm,
      filter_list,
      sort_list,
      exact_search,
      this.exactDiacritics,
      combinedStats,
    ) as string;
    log(`Got the raw search result: ${result}`);

    let {
      filtered_counts,
      total_counts,
      results,
      unfiltered_total,
      search_keywords,
      query_term_idfs,
    }: internal.PagefindSearchResponse = JSON.parse(result);

    let resultsInterface = results.map((result) => {
      let weighted_locations = result.l.map((l) => {
        let loc: PagefindWordLocation = {
          weight: l.w / 24.0,
          balanced_score: l.s,
          location: l.l,
        };

        if (l.v) {
          loc.verbose = {
            word_string: l.v.ws,
            length_bonus: l.v.lb,
          };
        }

        return loc;
      });
      let locations = weighted_locations.map((l) => l.location);

      let res: PagefindSearchResult = {
        id: result.p,
        score: result.s * this.indexWeight,
        words: locations,
        data: async () =>
          await this.loadFragment(result.p, result.g, weighted_locations, term),
      };

      if (result.params) {
        res.params = {
          document_length: result.params.dl,
          average_page_length: result.params.apl,
          total_pages: result.params.tp,
        };
      }

      if (result.scores) {
        res.scores = result.scores.map((r) => {
          return {
            search_term: r.w,
            idf: r.idf,
            saturating_tf: r.b_tf,
            raw_tf: r.r_tf,
            pagefind_tf: r.p_tf,
            score: r.s,
            params: {
              weighted_term_frequency: r.params.w_tf,
              pages_containing_term: r.params.pct,
              length_bonus: r.params.lb,
            },
          };
        });
      }

      if (result.mf && result.mf.length > 0) {
        res.matchedMetaFields = result.mf;
      }

      if (result.vms && result.vms.length > 0) {
        res.verbose_meta_scores = result.vms.map((s: any) => ({
          field_name: s.fn,
          field_weight: s.fw,
          matched_terms: s.mt,
          matched_idf: s.mi,
          query_total_idf: s.ti,
          coverage: s.cv,
          coverage_boost: s.cb,
        }));
      }

      return res;
    });

    const searchTime = Date.now() - searchStart;
    const realTime = Date.now() - start;

    log(
      `Found ${results.length} result${results.length == 1 ? "" : "s"} for "${term}" in ${Date.now() - searchStart}ms (${Date.now() - start}ms realtime)`,
    );
    let response: PagefindSearchResults = {
      results: resultsInterface,
      unfilteredResultCount: unfiltered_total,
      filters: filtered_counts,
      totalFilters: total_counts,
      timings: {
        preload: realTime - searchTime,
        search: searchTime,
        total: realTime,
      },
    };

    if (search_keywords) {
      response.search_keywords = search_keywords;
    }

    if (query_term_idfs) {
      response.query_term_idfs = query_term_idfs.map((q: any) => ({
        term: q.t,
        idf: q.i,
      }));
    }

    return response;
  }
}

export class Pagefind {
  primaryLanguage: string;
  searchID: number;
  primary: PagefindInstance;
  instances: PagefindInstance[];

  constructor(options: PagefindIndexOptions = {}) {
    this.primaryLanguage = "unknown";
    this.searchID = 0;

    this.primary = new PagefindInstance({
      ...options,
      primary: true,
    });
    this.instances = [this.primary];

    this.init(options?.language);
  }

  async options(options: PagefindIndexOptions) {
    // Using .options() only affects the primary Pagefind instance.
    await this.primary.options(options);
  }

  async enterPlaygroundMode() {
    // Using .enter_playground_mode() only affects the primary Pagefind instance.
    await this.primary.enterPlaygroundMode();
  }

  async init(overrideLanguage?: string) {
    if (isBrowser() && document?.querySelector) {
      const langCode =
        document.querySelector("html")?.getAttribute("lang") || "unknown";
      this.primaryLanguage = langCode.toLocaleLowerCase();
    }

    if (overrideLanguage) {
      this.primaryLanguage = overrideLanguage;
    }

    await this.primary.init(
      overrideLanguage ? overrideLanguage : this.primaryLanguage,
      {
        load_wasm: true,
      },
    );
  }

  async mergeIndex(indexPath: string, options: PagefindIndexOptions = {}) {
    if (this.primary.basePath.startsWith(indexPath)) {
      console.warn(
        `Skipping mergeIndex ${indexPath} that appears to be the same as the primary index (${this.primary.basePath})`,
      );
      return;
    }
    let newInstance = new PagefindInstance({
      primary: false,
      basePath: indexPath,
      ...options,
    });
    this.instances.push(newInstance);

    // Secondary instances rely on the primary instance having
    // loaded the webassembly, so we must wait for that to succeed.
    while (this.primary.wasm === null) {
      await asyncSleep(50);
    }

    await newInstance.init(options.language || this.primaryLanguage, {
      load_wasm: false,
    });

    const { language, ...remainingOptions } = options;
    await newInstance.options(remainingOptions);
  }

  mergeFilters(filters: PagefindFilterCounts[]) {
    const merged: PagefindFilterCounts = {};
    for (const searchFilter of filters) {
      for (const [filterKey, values] of Object.entries(searchFilter)) {
        if (!merged[filterKey]) {
          merged[filterKey] = values;
          continue;
        } else {
          const filter = merged[filterKey];
          for (const [valueKey, count] of Object.entries(values)) {
            filter[valueKey] = (filter[valueKey] || 0) + count;
          }
        }
      }
    }
    return merged;
  }

  async filters() {
    let filters = await Promise.all(this.instances.map((i) => i.filters()));
    return this.mergeFilters(filters);
  }

  async preload(term: string, options = {}) {
    await Promise.all(this.instances.map((i) => i.preload(term, options)));
  }

  async debouncedSearch(
    term: string,
    options?: PagefindSearchOptions,
    debounceTimeoutMs?: number,
  ): Promise<PagefindIndexesSearchResults | null> {
    const thisSearchID = ++this.searchID;
    this.preload(term, options);
    await asyncSleep(debounceTimeoutMs);

    if (thisSearchID !== this.searchID) {
      return null;
    }

    const searchResult = await this.search(term, options);
    if (thisSearchID !== this.searchID) {
      return null;
    }
    return searchResult;
  }

  async search(
    term: string,
    options: PagefindSearchOptions = {},
  ): Promise<PagefindIndexesSearchResults> {
    const prepared = await Promise.all(
      this.instances.map((i) => i.prepareSearch(term, options)),
    );
    const combinedStats = await this.combinedStats(prepared);
    let search = await Promise.all(
      this.instances.map(
        (i, n) =>
          i.runSearch(
            prepared[n],
            combinedStats,
          ) as Promise<PagefindSearchResults>,
      ),
    );

    const filters = this.mergeFilters(search.map((s) => s.filters));
    const totalFilters = this.mergeFilters(search.map((s) => s.totalFilters));
    const results = search
      .flatMap((s) => s.results)
      .sort((a, b) => b.score - a.score);
    const timings = search.map((s) => s.timings);
    const unfilteredResultCount = search.reduce(
      (sum, s) => sum + s.unfilteredResultCount,
      0,
    );

    let response: PagefindIndexesSearchResults = {
      results,
      unfilteredResultCount,
      filters,
      totalFilters,
      timings,
    };

    if (search[0].search_keywords) {
      response.search_keywords = search[0].search_keywords;
    }

    if (search[0].query_term_idfs) {
      response.query_term_idfs = search[0].query_term_idfs;
    }

    return response;
  }

  // Every merged index scores with term statistics summed over all of them,
  // so the merged ranking matches one index built over every site.
  async combinedStats(prepared: PreparedSearch[]): Promise<string> {
    if (this.instances.length < 2) return "";
    const all = await Promise.all(
      this.instances.map((i, n) => i.termStats(prepared[n])),
    );
    if (all.some((s) => s === null || s.term !== all[0]!.term)) return "";
    return all
      .map((s) => s!.stats.split(" ").map(Number))
      .reduce((sum, stats) => sum.map((n, i) => n + stats[i]))
      .join(" ");
  }
}
