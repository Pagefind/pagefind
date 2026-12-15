import test from "ava";
import { Pagefind, PagefindInstance } from "../lib/coupled_search";

(globalThis as any).pagefind_version = "0.0.0";
(globalThis as any).wasm_bindgen = {};

test.serial("queries use aliases for chunk selection and search but preserve original spelling", async t => {
  const instance = new PagefindInstance({ basePath: "/pagefind/" });
  instance.raw_ptr = 1;
  instance.loadedLanguage = "en";
  instance.substringAliases = { "ł": "l", "æ": "ae" };
  const requests: string[] = [];
  const searches: unknown[][] = [];
  instance.backend = {
    request_indexes: (_ptr: number, term: string) => {
      requests.push(term);
      return "[]";
    },
    request_filter_indexes: () => "[]",
    search: (...args: unknown[]) => {
      searches.push(args);
      return JSON.stringify({ results: [], filtered_counts: {}, total_counts: {}, unfiltered_total: 0 });
    },
  };
  await instance.search('"ŁÓDŹ Æ"');
  t.deepEqual(requests, ["lodz ae"]);
  t.deepEqual(searches[0].slice(1, 3), ["lodz ae", "łódź æ"]);
  t.is(searches[0][5], true);
  await instance.preload("ŁÓDŹ");
  t.deepEqual(requests, ["lodz ae", "lodz"]);
  t.is(searches.length, 1);

  for (const [canonical, queries] of [
    ["lodz", ["łódź", "lodz", "łodź", "lodź"]],
    ["alblcldl", ["ałblcłdł", "alblcldl", "albłcldł"]],
    ["alc", ["ąłć", "alc", "alć", "ąlć"]],
  ] as const) {
    for (const query of queries) {
      await instance.search(query);
      t.is(requests.at(-1), canonical, query);
      t.deepEqual(searches.at(-1)!.slice(1, 3), [canonical, query], query);
    }
  }
});

test.serial("old metadata defaults to an empty alias map", async t => {
  const instance = new PagefindInstance({ basePath: "/pagefind/" });
  globalThis.fetch = async () => Response.json({ version: "0.0.0", languages: {} });
  await instance.loadEntry();
  t.deepEqual(instance.substringAliases, {});
});

test.serial("merging compares maps structurally and registers only compatible indexes", async t => {
  // Avoid starting an unrelated primary network initialization.
  const pagefind = Object.create(Pagefind.prototype) as Pagefind;
  pagefind.primaryLanguage = "en";
  pagefind.primary = new PagefindInstance({ basePath: "/primary/" });
  pagefind.primary.wasm = {};
  pagefind.primary.substringAliases = { "ł": "l", "æ": "ae" };
  pagefind.instances = [pagefind.primary];
  const originalInit = PagefindInstance.prototype.init;
  let aliases = { "æ": "ae", "ł": "l" };
  PagefindInstance.prototype.init = async function () {
    this.substringAliases = aliases;
  };
  t.teardown(() => { PagefindInstance.prototype.init = originalInit; });
  await pagefind.mergeIndex("/compatible/");
  t.is(pagefind.instances.length, 2);
  aliases = { "æ": "a", "ł": "l" };
  await t.throwsAsync(pagefind.mergeIndex("/incompatible/"), {
    message: "Merged Pagefind indexes must use identical substring_aliases maps",
  });
  t.is(pagefind.instances.length, 2);
});
