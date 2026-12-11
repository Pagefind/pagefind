---
title: "Troubleshoot Hosting Pagefind"
nav_title: "Troubleshoot Hosting"
nav_section: Resources
weight: 81
---

Pagefind outputs a static bundle directory to your built site, and no hosting configuration is required.

## Check that the search bundle is served

A catch-all rewrite can return your site's HTML with status `200` when an index file is missing. In the browser's Network panel, open the request for `pagefind-entry.json` and check that its response contains JSON.

If you see HTML, deploy the complete generated Pagefind directory at the configured bundle path and exclude that directory from the catch-all rewrite. Search for a word you know is indexed on the deployed site in a fresh browser profile or [a separate virtual browser](https://cloudbrowser.tv/virtual-browser) to verify the fix.

## Compression

Pagefind handles compression of the files in the bundle directly, so no server gzip support is required.

## Content Security Policy (CSP)

If you have a strict content security policy enabled on your site, you may encounter issues with the Pagefind WebAssembly — this isn't specific to Pagefind but is an issue with CSP and WebAssembly.

The most widely-supported solution at the current moment is to ensure your Content Security Policy allows `script-src 'wasm-unsafe-eval'`, which is supported in Chrome, Firefox, Edge, and Safari since 2022.

> In the future, hopefully a `wasm-src` attribute / SRI hash validation will be supported in CSP, as proposed in [chrome#961485](https://bugs.chromium.org/p/chromium/issues/detail?id=961485), [chrome#945121](https://bugs.chromium.org/p/chromium/issues/detail?id=945121).
[Open an issue](https://github.com/pagefind/pagefind/issues) if this is now the case!

If you have any inline scripts initializing Pagefind you will also need `unsafe-inline`, but this could also be addressed by moving the Pagefind initialization into one of your existing JavaScript files.

## Web Workers

Pagefind runs search in a Web Worker by default. If your Content Security Policy restricts workers, you may need to add `worker-src 'self' blob:` to your CSP headers. Alternatively, you can disable the Web Worker by passing `noWorker: true` to your search configuration — see [Search API config](/docs/search-config/#no-worker) for details.
