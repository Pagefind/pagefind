import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPagefind } from "../svelte/load.js";

function captureErrors(t, currentScript = null) {
  const document = Object.getOwnPropertyDescriptor(globalThis, "document");
  globalThis.document = { currentScript };
  t.after(() => {
    if (document) Object.defineProperty(globalThis, "document", document);
    else delete globalThis.document;
  });
  const errors = [];
  t.mock.method(console, "error", (...args) => errors.push(args));
  return errors;
}

for (const base_path of ["/pagefind/", "/custom/search/"]) {
  test(`a failed import reports the attempted path ${base_path}`, async (t) => {
    const errors = captureErrors(t);
    assert.equal(await loadPagefind(base_path), undefined);
    assert.equal(errors[0][0].code, "ERR_MODULE_NOT_FOUND");
    assert.equal(
      errors[1][0],
      `Pagefind couldn't be loaded from ${base_path}pagefind.js\nYou can configure this by passing a bundlePath option to PagefindUI`
    );
    assert.equal(errors[2][0], "no known script location");
    assert.equal(errors.length, 3);
  });
}

test("the original import error is logged unchanged", async (t) => {
  const errors = captureErrors(t);
  const base_path = 'data:text/javascript,throw new Error("bundle failed");//';
  const original = await import(`${base_path}pagefind.js`).catch((e) => e);
  assert.equal(await loadPagefind(base_path), undefined);
  assert.equal(errors[0][0], original);
});

test("the script location is included when available", async (t) => {
  const errors = captureErrors(t, {
    tagName: "SCRIPT",
    src: "https://example.test/pagefind/pagefind-ui.js",
  });
  await loadPagefind("/pagefind/");
  assert.equal(
    errors[2][0],
    "[DEBUG: Loaded from https://example.test/pagefind/pagefind-ui.js]"
  );
});

test("a non-script element cannot supply the script location", async (t) => {
  const errors = captureErrors(t, {
    tagName: "IMG",
    get src() {
      assert.fail("a non-script source must not be read");
    },
  });
  await loadPagefind("/pagefind/");
  assert.equal(errors[2][0], "no known script location");
});

test("a successful import returns the module without logging", async (t) => {
  const errors = captureErrors(t);
  const base_path = "data:text/javascript,export const loaded = true;//";
  const expected = await import(`${base_path}pagefind.js`);
  assert.equal(await loadPagefind(base_path), expected);
  assert.deepEqual(errors, []);
});
