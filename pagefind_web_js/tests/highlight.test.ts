import test from "ava";

(globalThis as any).window = {};
const { default: PagefindHighlight } = await import("../lib/highlight");

test.serial("highlights once using embedded aliases and preserves caller options", t => {
  (globalThis as any).pagefind_substring_aliases = { "ł": "l", "æ": "ae" };
  t.teardown(() => { delete (globalThis as any).pagefind_substring_aliases; });
  const marks: any[] = [];
  let removals = 0;
  let requests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { requests++; throw new Error("unexpected fetch"); };
  t.teardown(() => { globalThis.fetch = originalFetch; });
  const each = () => {};
  const done = () => {};
  class TestHighlight extends PagefindHighlight {
    getHighlightParams() { return ["l", "ae"]; }
    createMarkInstance() {
      return {
        mark: (text: string[], options: any) => { marks.push({ text, options }); },
        unmark: () => { removals++; },
      } as any;
    }
  }
  new TestHighlight({
    addStyles: false,
    markOptions: { className: "", synonyms: { "ł": "custom" }, each, done },
  });
  t.is(marks.length, 1);
  t.deepEqual(marks[0].text, ["l", "ae"]);
  t.deepEqual(marks[0].options.synonyms, { "ł": "custom", "æ": "ae" });
  t.is(marks[0].options.each, each);
  t.is(marks[0].options.done, done);
  t.is(removals, 0);
  t.is(requests, 0);
});

test.serial("highlighting works without an embedded alias map", t => {
  let synonyms;
  const instance = Object.create(PagefindHighlight.prototype) as InstanceType<typeof PagefindHighlight>;
  instance.markOptions = { synonyms: { "x": "custom" } };
  instance.markText({
    mark: (_text: string[], options: any) => { synonyms = options.synonyms; },
  } as any, ["x"]);
  t.deepEqual(synonyms, { "x": "custom" });
});
