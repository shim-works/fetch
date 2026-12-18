<h1 align="center">🎾<br />@shim-works/fetch</h1>

<p align="center"><strong>fetch for the TV under the stairs.</strong></p>

<p align="center">
  The full fetch API, with whatwg-fetch's behaviour, built for smart TVs, set-top boxes and other hardware that's past its prime.<br />
  Chrome 38+ / Safari 7.1+. No dependencies.
</p>

<p align="center">
  <strong>4.6× faster</strong> than whatwg-fetch on a 2017 LG TV<br />
  <strong>13× shorter</strong> GC pauses under stress (Chromium 41)<br />
  <strong>2.1× less</strong> garbage than whatwg-fetch
</p>

<br />

Old TVs don't die of slow networks; they die of garbage. Every request a polyfill makes leaves objects behind, and on a 2017 TV the collector stops your scroll to clean them up.

`@shim-works/fetch` gives you whatwg-fetch's API at unfetch's speed, and leaves almost nothing behind: one promise, one XHR, one response and one headers object per request, plus one bound function when you pass a `signal`.

---

## Install

```sh
npm install @shim-works/fetch
```

Import it first in your entry file. It only installs where the engine has no `fetch`, and never replaces a native one:

```js
import '@shim-works/fetch';
import App from './App';
```

Rather not touch globals? `import { fetch } from '@shim-works/fetch/ponyfill'`. No bundler? `dist/index.global.js` drops straight into a `<script>` tag.

### Works great with [@shim-works/abort-controller](https://github.com/shim-works/abort-controller)

Chrome below 66 has no `AbortController`, so there's nothing to pass as a `signal`. Add the pair and you get the lot: abort, `reason`, `AbortSignal.timeout()` and `AbortSignal.any()`, built for the same slow hardware.

```js
import '@shim-works/abort-controller';
import '@shim-works/fetch';
```

Either order works. Where the engine has its own `fetch` but no `AbortController` (Chrome 42–65), abort-controller wraps the native one, so `fetch` doesn't need to install at all. Tested together on Chromium 41, 43, 49, 56, 61, 66, 73 and 78, and current Chrome (18 Dec 2026).

Every build is already ES5. If your bundler runs Babel over `node_modules`, you can leave `@shim-works` out: there's nothing left to lower, and `useBuiltIns: 'usage'` would only add core-js for what we already feature-detect.

## The numbers

### On a real 2017 LG Smart TV (webOS 3.5 / Chrome 38)

| Workload | whatwg-fetch | unfetch | @shim-works/fetch | vs whatwg-fetch |
|---|---:|---:|---:|---:|
| Rail scroll (200 pages) | 1,489 ms | 437 ms | **326 ms** | **4.6× faster** |
| Play action (50 plays) | 630 ms | n/a* | **109 ms** | **5.8× faster** |
| Longest scroll frame | 67 ms | 17 ms | **17 ms** | **3.9× shorter** |
| Main-thread time per request | 7.4 ms | 2.2 ms | **1.6 ms** | **4.6× less** |

<sub>*unfetch has no `arrayBuffer()`, so it can't run the playback test.</sub>

### Stress test on Chromium 41 (emulator, 2,000 passes, 4 requests in flight)

The same requests hammered back to back, to show what each library costs the garbage collector.

| Metric | whatwg-fetch | unfetch | @shim-works/fetch | Result |
|---|---:|---:|---:|---|
| Polyfill churn time | 13.04 s | 1,114 ms | **626 ms** | **20.9× less** than whatwg-fetch, **1.8× less** than unfetch |
| JS garbage allocated | 155 MB | 89 MB | **73 MB** | **2.1× less** than whatwg-fetch, **1.2× less** than unfetch |
| GC pause time | 149 ms | 104 ms | **12 ms** | **13× less** than whatwg-fetch, **9× less** than unfetch |

### What you get

| | whatwg-fetch | unfetch | @shim-works/fetch |
|---|:---:|:---:|:---:|
| `fetch()`, `text()`, `json()`, `blob()` | ✅ | ✅ | ✅ |
| `Headers`, `Request`, `Response` | ✅ | ❌ | ✅ |
| `arrayBuffer()` and url-encoded `formData()` | ✅ | ❌ | ✅ |
| `signal` / abort | ✅ | ❌ | ✅ |
| `bodyUsed`, `Response.error()`, `Response.redirect()` | ✅ | ❌ | ✅ |
| Network errors and timeouts reject with `TypeError` | ✅ | ❌ | ✅ |

<sub>Timeouts here are the browser's own: a connection that times out fails like any network error. Neither polyfill sets an XHR `timeout`. For a time limit of your own, pass `AbortSignal.timeout(ms)` as the `signal`: the request rejects with its `TimeoutError`.</sub>

## Migrating

One line. Swap it in, and don't load two fetch polyfills at once:

```diff
- import 'whatwg-fetch';
+ import '@shim-works/fetch';
```

One difference from whatwg-fetch: once a request's signal aborts, reading its body rejects with the abort reason, even if the response had already arrived. Native fetch does the same.

## Status

Alpha: the API is in place, the internals are still being tuned. [MIT](LICENSE).
