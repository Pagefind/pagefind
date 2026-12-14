import test from 'ava';

import { PagefindInstance } from "../lib/coupled_search";

(globalThis as any).pagefind_version = "0.0.0";
(globalThis as any).wasm_bindgen = {};

test.serial('a failed index chunk fetch is retried by a later search', async t => {
    const instance = new PagefindInstance({ basePath: "/pagefind/" });
    instance.raw_ptr = 1;

    const loaded_chunks: string[] = [];
    instance.backend = {
        load_index_chunk: (_ptr: number, chunk: Uint8Array) => {
            loaded_chunks.push(new TextDecoder().decode(chunk));
            return 1;
        },
    };

    let requests = 0;
    globalThis.fetch = async () => {
        requests += 1;
        if (requests === 1) {
            return new Response("<h1>404 Not Found</h1>", { status: 404 });
        }
        return new Response(new TextEncoder().encode("pagefind_dcdchunk"));
    };

    await t.throwsAsync(() => instance.loadChunk("aaaa"));
    t.deepEqual(loaded_chunks, []);

    await instance.loadChunk("aaaa");
    t.deepEqual(loaded_chunks, ["chunk"]);
});

test.serial('a failed filter chunk fetch rejects and is retried by a later load', async t => {
    const instance = new PagefindInstance({ basePath: "/pagefind/" });
    instance.raw_ptr = 1;

    const loaded_filters: string[] = [];
    instance.backend = {
        load_filter_chunk: (_ptr: number, chunk: Uint8Array) => {
            loaded_filters.push(new TextDecoder().decode(chunk));
            return 1;
        },
    };

    let requests = 0;
    globalThis.fetch = async () => {
        requests += 1;
        if (requests === 1) {
            return new Response("<h1>502 Bad Gateway</h1>", { status: 502 });
        }
        return new Response(new TextEncoder().encode("pagefind_dcdfilter"));
    };

    await t.throwsAsync(() => instance.loadFilterChunk("bbbb"));
    t.deepEqual(loaded_filters, []);

    await instance.loadFilterChunk("bbbb");
    t.deepEqual(loaded_filters, ["filter"]);
});

test.serial('search() rejects when an index chunk fails to load and recovers on retry', async t => {
    const instance = new PagefindInstance({ basePath: "/pagefind/" });
    instance.raw_ptr = 1;
    instance.backend = {
        request_indexes: () => JSON.stringify(["aaaa"]),
        request_filter_indexes: () => JSON.stringify([]),
        load_index_chunk: () => 1,
        search: () =>
            JSON.stringify({
                filtered_counts: {},
                total_counts: {},
                results: [{ p: "page-1", g: "group-1", s: 1, l: [] }],
                unfiltered_total: 1,
            }),
    };

    let requests = 0;
    globalThis.fetch = async () => {
        requests += 1;
        if (requests === 1) {
            return new Response("<h1>500 Internal Server Error</h1>", { status: 500 });
        }
        return new Response(new TextEncoder().encode("pagefind_dcdchunk"));
    };

    await t.throwsAsync(() => instance.search("hello"));

    const result = await instance.search("hello");
    t.is(result?.unfilteredResultCount, 1);
    t.is(result?.results.length, 1);
    t.is(result?.results[0]?.id, "page-1");
});

test.serial('search() rejects when a filter chunk fails to load and recovers on retry', async t => {
    const instance = new PagefindInstance({ basePath: "/pagefind/" });
    instance.raw_ptr = 1;
    instance.backend = {
        request_indexes: () => JSON.stringify([]),
        request_filter_indexes: () => JSON.stringify(["bbbb"]),
        load_filter_chunk: () => 1,
        search: () =>
            JSON.stringify({
                filtered_counts: { tag: { docs: 1 } },
                total_counts: { tag: { docs: 1 } },
                results: [{ p: "page-2", g: "group-2", s: 1, l: [] }],
                unfiltered_total: 1,
            }),
    };

    let requests = 0;
    globalThis.fetch = async () => {
        requests += 1;
        if (requests === 1) {
            return new Response("<h1>503 Service Unavailable</h1>", { status: 503 });
        }
        return new Response(new TextEncoder().encode("pagefind_dcdfilter"));
    };

    await t.throwsAsync(() => instance.search("hello", { filters: { tag: ["docs"] } }));

    const result = await instance.search("hello", { filters: { tag: ["docs"] } });
    t.is(result?.unfilteredResultCount, 1);
    t.is(result?.results[0]?.id, "page-2");
});

test.serial('filters() rejects when a filter chunk fails to load and recovers on retry', async t => {
    const instance = new PagefindInstance({ basePath: "/pagefind/" });
    instance.raw_ptr = 1;
    instance.backend = {
        request_all_filter_indexes: () => JSON.stringify(["bbbb"]),
        load_filter_chunk: () => 1,
        filters: () => JSON.stringify({ tag: { docs: 1 } }),
    };

    let requests = 0;
    globalThis.fetch = async () => {
        requests += 1;
        if (requests === 1) {
            return new Response("<h1>404 Not Found</h1>", { status: 404 });
        }
        return new Response(new TextEncoder().encode("pagefind_dcdfilter"));
    };

    await t.throwsAsync(() => instance.filters());

    const filters = await instance.filters();
    t.deepEqual(filters, { tag: { docs: 1 } });
});

test.serial('preload() does not reject on chunk failure and retries on subsequent search()', async t => {
    const instance = new PagefindInstance({ basePath: "/pagefind/" });
    instance.raw_ptr = 1;
    instance.backend = {
        request_indexes: () => JSON.stringify(["aaaa"]),
        request_filter_indexes: () => JSON.stringify([]),
        load_index_chunk: () => 1,
        search: () =>
            JSON.stringify({
                filtered_counts: {},
                total_counts: {},
                results: [{ p: "page-3", g: "group-3", s: 1, l: [] }],
                unfiltered_total: 1,
            }),
    };

    let requests = 0;
    globalThis.fetch = async () => {
        requests += 1;
        if (requests === 1) {
            return new Response("<h1>500 Internal Server Error</h1>", { status: 500 });
        }
        return new Response(new TextEncoder().encode("pagefind_dcdchunk"));
    };

    await t.notThrowsAsync(() => instance.preload("hello"));

    const result = await instance.search("hello");
    t.is(result?.results.length, 1);
    t.is(result?.results[0]?.id, "page-3");
});

test.serial('a failed fragment group fetch is retried by a later search', async t => {
    const instance = new PagefindInstance({ basePath: "/pagefind/" });

    // A fragment group is a single JSON object of page hash -> fragment
    const fetches: string[] = [];
    const group_body = JSON.stringify({
        aaa: { content: "First grouped fragment", url: "/grouped/", anchors: [], meta: {} },
        ccc: { content: "Second grouped fragment", url: "/grouped/", anchors: [], meta: {} },
    });
    globalThis.fetch = async (input) => {
        fetches.push(input.toString());
        if (fetches.length === 1) {
            return new Response("<h1>404 Not Found</h1>", { status: 404 });
        }
        return new Response(new TextEncoder().encode(`pagefind_dcd${group_body}`), { status: 200 });
    };

    await t.throwsAsync(() => instance.loadFragment("aaa", "en_group_bbb"));

    // A different page from the same group must refetch the group, not reuse the failure
    const fragment = await instance.loadFragment("ccc", "en_group_bbb");
    t.is(fragment.url, "/grouped/");
    t.is(fetches.length, 2);
    t.is(fetches[1], "/pagefind/fragment/en_group_bbb.pf_fragment");

    // Both pages are then served from the single cached group fetch
    await instance.loadFragment("aaa", "en_group_bbb");
    t.is(fetches.length, 2);
});
