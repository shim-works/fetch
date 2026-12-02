<h1 align="center">@shim-works/fetch</h1>

<p align="center"><strong>A fetch polyfill for weak hardware.</strong></p>

<p align="center">
  unfetch's surface, built for smart TVs, set-top boxes and other resource-constrained devices.
  Chrome 38+ / Safari 7.1+. No dependencies, no other polyfill required.
</p>

<br />

Part of the [Spackle](https://github.com/shim-works/spackle) family: one self-contained island, measured on
the engines it's for. Where those engines have no `fetch`, it installs one that makes as little garbage as
the job allows. Where they have one, it steps aside.

<br />

---

## 📊 Benchmarks

<!-- BENCH:START -->
Measured in emulator on 2026-12-02: real Chromium 41, 45, 50, 56, 61 and 100, a fresh browser per job, 64 MB JavaScript heap, 80% of one CPU core, two runs per test with the library order swapped (medians). Garbage and GC pauses come from V8's own `--trace-gc` log. Raw data: [`results/agentic/2026-12-02/`](results/agentic/2026-12-02/).

### 🔥 Churn: the library's own cost

Every workload except the 500 KB JSON parse (identical work for every library), 2,000 passes, 4 requests in flight, through a fake `XMLHttpRequest` that is the same for all three. This is what each library adds around the XHR.

| Chromium | Time · ours | Time · unfetch | Time · whatwg-fetch | Garbage · ours | Garbage · unfetch | Garbage · whatwg-fetch | GC pause · ours | GC pause · unfetch | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 41 | **626 ms** | 1,114 ms | 13.04 s | **73 MB** | 89 MB | 155 MB | **12 ms** | 104 ms | 149 ms |
| 45 | **550 ms** | 788 ms | 12.82 s | **70 MB** | 87 MB | 158 MB | **2 ms** | 39 ms | 86 ms |
| 50 | **520 ms** | 638 ms | 14.62 s | **82 MB** | 102 MB | 159 MB | **4 ms** | 38 ms | 292 ms |
| 56 | **550 ms** | 632 ms | 15.35 s | **38 MB** | 67 MB | 126 MB | **32 ms** | 56 ms | 233 ms |
| 61 | **152 ms** | 216 ms | 11.24 s | **38 MB** | 43 MB | 120 MB | **2 ms** | 30 ms | 151 ms |
| 100 | **107 ms** | 126 ms | 8,253 ms | **13 MB** | 24 MB | 50 MB | **2 ms** | 5 ms | 22 ms |

| Chromium | 41 | 45 | 50 | 56 | 61 | 100 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Time vs unfetch** | 1.8× less | 1.4× less | 1.2× less | 1.1× less | 1.4× less | 1.2× less |
| **Garbage vs unfetch** | 1.2× less | 1.2× less | 1.2× less | 1.8× less | 1.1× less | 1.8× less |
| **GC pause vs unfetch** | 9.0× less | 15.5× less | 9.7× less | 1.8× less | 14.8× less | 2.8× less |
| **Time vs whatwg-fetch** | 20.9× less | 23.3× less | 28.1× less | 27.9× less | 73.7× less | 77.1× less |
| **Garbage vs whatwg-fetch** | 2.1× less | 2.2× less | 1.9× less | 3.3× less | 3.1× less | 3.8× less |
| **GC pause vs whatwg-fetch** | 13.0× less | 34.6× less | 75.0× less | 7.3× less | 75.5× less | 11.8× less |

Ours triggers no full collection in this test on any engine but Chromium 56, which collects more often for every library (2.5 for ours, 3 for unfetch, 6.5 for whatwg-fetch).

**Against the previous build** ([`results/agentic/2026-12-01-globals/`](results/agentic/2026-12-01-globals/)), which had no `bodyUsed`, `signal`, `Response.error()` and the rest of the spec batch:

| Chromium | 41 | 45 | 50 | 56 | 61 | 100 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Time** | 749 ms → 626 ms | 571 ms → 550 ms | 486 ms → 520 ms | 549 ms → 550 ms | 169 ms → 152 ms | 99 ms → 107 ms |
| **Garbage** | 64 MB → 73 MB | 75 MB → 70 MB | 82 MB → 82 MB | 40 MB → 38 MB | 29 MB → 38 MB | 14 MB → 13 MB |
| **GC pause** | 28 ms → 12 ms | 21 ms → 2 ms | 20 ms → 4 ms | 40 ms → 32 ms | 16 ms → 2 ms | 3 ms → 2 ms |

GC pauses are down on every engine, with no full collection during the run except on Chromium 56 (2.5, from 3). Time is faster on 41, 45 and 61, level on 56, and 7–8% slower on 50 and 100. Garbage is mixed: lower on 45, 56 and 100, level on 50, higher on 41 and 61. The spec features cost something per response; removing the per-request closures (state on the XHR, shared handlers) bought most of it back.

### 🧩 Features: signals, `Request`, cache

What a modern TV app adds on top of plain GETs: a signal on every request (almost never aborted), a request aborted in flight, `fetch(new Request(...))`, and `cache: 'no-store'`. 2,000 passes, fake `XMLHttpRequest`, a minimal signal object (old Chromium has no `AbortController`). unfetch has no abort and no `Request`, so it can't run this.

| Chromium | Time · ours | Time · whatwg-fetch | Garbage · ours | Garbage · whatwg-fetch | GC pause · ours | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|
| 41 | **575 ms** | 6,982 ms | **62 MB** | 102 MB | **13 ms** | 117 ms |
| 45 | **642 ms** | 6,678 ms | **58 MB** | 104 MB | **2 ms** | 52 ms |
| 50 | **392 ms** | 9,820 ms | **65 MB** | 106 MB | **3 ms** | 94 ms |
| 56 | **446 ms** | 9,286 ms | **36 MB** | 74 MB | **31 ms** | 278 ms |
| 61 | **169 ms** | 6,839 ms | **40 MB** | 71 MB | **2 ms** | 100 ms |
| 100 | **100 ms** | 4,731 ms | **14 MB** | 26 MB | **2 ms** | 12 ms |

### 🧊 An already-aborted signal

`fetch()` given a signal that is already aborted, 2,000 passes, one run per engine. whatwg-fetch rejects inside the `Promise` executor; on Chromium 41 a promise rejected before it has a handler freezes the renderer, and the job never finishes. Ours rejects in a reaction instead, one microtask later. That is the one web-platform-tests check whatwg-fetch passes and ours doesn't ("Already aborted signal rejects immediately"), on purpose.

| Chromium | ours | whatwg-fetch |
|---|---:|---:|
| 41 | **57 ms** | froze (timed out) |
| 45 | **78 ms** | 157 ms |
| 50 | **40 ms** | 69 ms |
| 56 | **26 ms** | 43 ms |
| 61 | **5 ms** | 13 ms |
| 100 | **3 ms** | 14 ms |

Raw data: [`results/agentic/2026-12-02-abort-before/`](results/agentic/2026-12-02-abort-before/).

### 📦 Binary bodies: `arrayBuffer()` and `blob()`

A 64 KB `application/octet-stream` body read with `arrayBuffer()` and `blob()`, and a JSON body read with `arrayBuffer()`, 2,000 passes, fake `XMLHttpRequest`. unfetch has no `arrayBuffer()`, so only whatwg-fetch is compared.

| Chromium | Time · ours | Time · whatwg-fetch | Garbage · ours | Garbage · whatwg-fetch | GC pause · ours | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|
| 41 | **818 ms** | 5,584 ms | **27 MB** | 72 MB | **16 ms** | 90 ms |
| 45 | **702 ms** | 4,576 ms | **30 MB** | 72 MB | **36 ms** | 43 ms |
| 50 | **856 ms** | 4,623 ms | **34 MB** | 74 MB | **40 ms** | 125 ms |
| 56 | **1,115 ms** | 5,330 ms | **11 MB** | 47 MB | **31 ms** | 64 ms |
| 61 | **1,136 ms** | 4,356 ms | **12 MB** | 44 MB | **10 ms** | 38 ms |
| 100 | **400 ms** | 2,634 ms | **6 MB** | 20 MB | **8 ms** | 16 ms |

### ⏱️ Speed: per call, everything included

All seven workloads (including the 500 KB JSON parse), 200 sequential calls each after a warm-up, fake `XMLHttpRequest`. Sum of the seven timings.

| Chromium | ours | unfetch | whatwg-fetch |
|---|---:|---:|---:|
| 41 | **1,591 ms** | 1,576 ms | 5,480 ms |
| 45 | **1,462 ms** | 1,474 ms | 5,352 ms |
| 50 | **1,713 ms** | 1,478 ms | 6,050 ms |
| 56 | **1,358 ms** | 1,372 ms | 5,830 ms |
| 61 | **1,079 ms** | 1,194 ms | 5,480 ms |
| 100 | **226 ms** | 234 ms | 3,416 ms |

With a 500 KB `JSON.parse` in the mix both lean libraries mostly measure the parser, which swings by a second or more between runs on the old engines. Ours and unfetch are level within that noise; whatwg-fetch is 3–15× slower, chiefly its `setTimeout(0)` before every resolve and the `FileReader` behind every `text()`/`json()`.

### 🏋️ Stress: everything, 4 in flight

All seven workloads including the 500 KB JSON parse, 500 passes, 4 requests in flight, fake `XMLHttpRequest`.

| Chromium | Time · ours | Time · unfetch | Time · whatwg-fetch | Garbage · ours | Garbage · unfetch | Garbage · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|
| 41 | **3,880 ms** | 4,394 ms | 9,998 ms | **850 MB** | 861 MB | 871 MB |
| 45 | **3,556 ms** | 3,753 ms | 9,359 ms | **822 MB** | 856 MB | 868 MB |
| 50 | **3,971 ms** | 3,758 ms | 9,608 ms | **818 MB** | 822 MB | 858 MB |
| 56 | **4,042 ms** | 4,134 ms | 8,806 ms | **822 MB** | 828 MB | 844 MB |
| 61 | **2,922 ms** | 3,666 ms | 8,430 ms | **834 MB** | 842 MB | 872 MB |
| 100 | **572 ms** | 598 ms | 2,332 ms | **223 MB** | 224 MB | 232 MB |

About 800 MB of each column is `JSON.parse` output, the same for every library, and its timing noise decides the time column between ours and unfetch.

### 🌐 Real network

Real XHR against a local server, `stress-net` (500 passes, 4 in flight), with the engine's own `fetch` where it has one (45 and up). The request itself dominates, so this is the "does it survive contact" check, not the headline.

| Chromium | ours | unfetch | whatwg-fetch | native |
|---|---:|---:|---:|---:|
| 41 | **8,030 ms** | 7,998 ms | 17.24 s | — |
| 45 | **8,281 ms** | 8,188 ms | 16.25 s | 8,698 ms |
| 50 | **7,460 ms** | 6,684 ms | 15.94 s | 8,618 ms |
| 56 | **6,828 ms** | 6,768 ms | 15.54 s | 8,470 ms |
| 61 | **5,888 ms** | 5,987 ms | 14.89 s | 7,458 ms |
| 100 | **5,902 ms** | 6,256 ms | 8,264 ms | 6,186 ms |

Ours and unfetch are level within network noise; whatwg-fetch is about 2× slower on every old engine. Over a real network whatwg-fetch shows less JS-heap garbage than either, because it reads bodies as Blobs that live outside the JS heap, then pays for it in time.

### ✅ On-device checks (`verify`)

22 behaviour checks over the real network, on every Chromium above (ours runs a 23rd: the `__polyfilled` marker, which only says whose `fetch` is installed). Raw data: [`results/agentic/2026-12-02-verify/`](results/agentic/2026-12-02-verify/).

| | failed on every Chromium | which |
|---|:---:|---|
| **ours** | **0** | — |
| unfetch | 8 | no `Headers` / `Request` / `Response` (4 rows); no `arrayBuffer()` (2 rows); `blob()` of binary is the wrong size and untyped; rejects network errors with the raw `ProgressEvent`, not a `TypeError` |
| whatwg-fetch | 2 | `headers.keys()` / `entries()` are iterators, not unfetch's arrays |
<!-- BENCH:END -->

<br />

---

## 🤔 Why?

On a 2015-era TV engine, every allocation is work for a collector that stops the world to do it. The two
usual polyfills both pay per request:

- **whatwg-fetch** builds a `Request`, a `Headers` and a `Response` per call, reads every body as a `Blob`
  through a `FileReader`, parses every response header with regex/split/trim twice, and waits an extra
  `setTimeout(0)` before resolving.
- **unfetch** is lean, but builds 2 objects and 7 closures per response (again per `clone()`),
  and lower-cases and regex-scans the whole header block on every response, read or not.

`@shim-works/fetch` keeps unfetch's surface and cuts the rest:

- **One object per response.** Methods live on prototypes.
- **Headers parsed lazily, once.** `get`/`has` go straight to the XHR; `keys()`/`entries()` scan the raw
  block on first call with `indexOf`, no regex.
- **Text bodies.** `text()` and `json()` read `responseText`: no Blob, no FileReader, no extra copy.
- **Binary bodies.** The `Content-Type` decides, before the body arrives, whether the XHR reads it as an
  `ArrayBuffer`; `arrayBuffer()` hands that buffer over without copying (unless the response was cloned).
- **No timers.** It resolves on the XHR's `load`.
- **Nothing left hanging.** Handlers are dropped as soon as a request settles; timeouts and aborts reject
  (unfetch never settles on those).

<br />

---

## 📥 Installation

```sh
npm install @shim-works/fetch
```

Import it once, first, in your app's entry file:

```js
import '@shim-works/fetch';
```

It installs `window.fetch`, `Headers`, `Request` and `Response` only where the engine has no `fetch` (Chrome < 42, Safari < 10.1). A native `fetch` is
never replaced or wrapped.

Want the function without touching globals?

```js
import { fetch, Headers, Request, Response } from '@shim-works/fetch/ponyfill';
```

No bundler? `dist/index.global.js` is an ES5 script for a `<script>` tag.

<br />

---

## 🧩 Supported surface

unfetch's, plus the spec's constructors, the Body mixin on both `Request` and `Response`, and `arrayBuffer()`:

```js
fetch(url | Request, { method, headers, body, credentials, signal })
new Headers(init)  ·  new Request(url | Request, init)  ·  new Response(body, init)
```

| Response member | Behaviour |
|---|---|
| `ok` | `status` is 2xx |
| `status`, `statusText` | from the XHR |
| `url` | the final URL after redirects; the requested URL where the engine has no `responseURL` (Safari 7.1) |
| `text()` | `Promise<string>` |
| `json()` | `Promise<any>`, rejects on a bad body |
| `arrayBuffer()` | `Promise<ArrayBuffer>`: exact bytes for binary types, UTF-8 bytes for text types |
| `blob()` | `Promise<Blob>`, typed from `Content-Type`, binary-correct |
| `formData()` | `Promise<FormData>` from an `application/x-www-form-urlencoded` body |
| `bodyUsed` | `true` once a reader ran; a second read rejects with `TypeError` (a null body is never used) |
| `clone()` | a second response over the same body; throws once the body was read |
| `type` | `'default'` constructed; `'basic'` same-origin or `data:`, `'cors'` otherwise |
| `redirected` | the final URL isn't the requested one (`false` where the engine has no `responseURL`) |
| `headers.get(name)`, `has(name)` | case-insensitive; repeated names joined with `", "` |
| `headers.keys()`, `entries()` | arrays, lower-case names, first-seen order |

| Headers | Behaviour |
|---|---|
| `new Headers(init)` | from a record, `[name, value]` pairs or another `Headers`; `null`, a number or bad names / values throw `TypeError` |
| `get`, `has`, `append`, `set`, `delete`, `forEach` | as the spec, invalid names throw; a response's headers are immutable |
| `keys()`, `values()`, `entries()` | arrays (unfetch), not iterators; sorted, except a response's (first-seen order) |

`new Request(url, init)` resolves the URL, normalises the method and keeps `headers`, `credentials`, `mode`
and the body for `fetch()`, with the readers above and `bodyUsed`; `clone()`. `new Response(body, init)` takes
a string, `ArrayBuffer`, typed array, `Blob`, `URLSearchParams` or `null` body, `status` (200–599; a 204 /
205 / 304 with a body throws), `statusText` and `headers`. Both set `Content-Type` from the body when none is
given, as the spec. `Response.error()` and `Response.redirect(url, status)`. A fetched response is
`instanceof Response`, its headers `instanceof Headers`.

- `headers` in `fetch()` and `Request` may be a record, pairs or a `Headers`.
- `credentials: 'include'` sends cookies cross-origin (`withCredentials`).
- Network errors reject with `TypeError('Network request failed')`; HTTP error statuses resolve.
- A `GET` or `HEAD` with a body rejects with `TypeError`, as the spec.
- `signal`, as whatwg-fetch: aborting cancels the XHR and rejects with an `AbortError` (an `Error` so named;
  the signal's `reason` where it has one). `AbortController` itself is not included, as whatwg-fetch: use the
  engine's (Chrome 66+, Safari 12.1+) or a polyfill.

Bodies are read as binary unless the `Content-Type` is `text/*`, or contains `json`, `xml`, `javascript` or
`x-www-form-urlencoded`. A binary body served with a text type is decoded as text, so `arrayBuffer()` and
`blob()` return its UTF-8 re-encoding, not the original bytes.

**Not supported (yet):** `FormData` bodies in `new Response()` / `new Request()` (`fetch()` sends them),
multipart `formData()`, streaming bodies (`body`), `AbortController` (the class; `signal` is supported), `cache`, `redirect`,
`referrer`, `integrity`, the forbidden-header guard, read-only `Request` attributes, `Set-Cookie` kept apart,
header value trimming, Safari 7.0 (no native `Promise`).

<br />

---

## 🧪 How it was tested

- **Unit tests:** `npm test`. Real browsers (Playwright Chromium + WebKit), polyfill and native side by side
  on the same fixture endpoints, plus a parity suite against unfetch 5 itself.
- **Old engines:** [emulator](https://github.com/shim-works) runs real Chromium builds from 41 up inside old
  Electron releases. Its crawler launches a fresh browser per job with a 64 MB JavaScript heap, 80% of one
  CPU core, and V8's own GC log, then lines the log up with the page's marks.

```sh
npm run bench:vendor && npm run bench:serve          # http://localhost:8097/agentic-test
# from emulator:
node scripts/crawl.js --base http://localhost:8097 \
  --libs fetch,unfetch,whatwg-fetch \
  --tests verify,speed,stress,churn,binary,retention,speed-net,stress-net \
  --out <repo>/results/agentic/<date>
```

Two layers, because a real request takes milliseconds and the library's own work takes microseconds:

- **Isolated** (`speed`, `stress`, `churn`, `binary`, `retention`): a fake `XMLHttpRequest`, identical for every
  library, serving the same bytes as the server. Measures only what each library does around the XHR.
  For `responseType: 'blob'` it hands out a `slice()` of a per-route Blob, as a real XHR hands out a
  Blob over bytes already in blob storage.
- **Real network** (`speed-net`, `stress-net`): against the local server, to show the gap survives a real
  XHR. Add `--libs native` to compare with the engine's own `fetch` where it has one.

Native `fetch`, `Request`, `Response`, `Headers`, `AbortController` and `AbortSignal` are deleted before
each library loads, so every engine runs the polyfill.

`verify` is the on-device check list (`bench/verify.js`). Open
`/frame.html?test=verify&lib=fetch` on a real TV or BrowserStack to run it on Chrome 38 / Safari 7.1;
opened directly, it lists PASS / FAIL per check on the page.

Not yet run on Chrome 38, Safari 7.1 or a real TV: emulator starts at Chromium 41. The built files are
checked to load and install with no `Symbol` (as on Safari 7.1/8) by `scripts/check-no-symbol.mjs`.

<br />

---

## License

MIT
