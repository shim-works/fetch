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
Measured in emulator on 2026-12-01: real Chromium 41, 45, 50, 56, 61 and 100, a fresh browser per job, 64 MB JavaScript heap, 80% of one CPU core, two runs per test with the library order swapped, three for `churn` and `stress` (medians). Garbage and GC pauses come from V8's own `--trace-gc` log. Raw data: [`results/agentic/2026-12-01-globals/`](results/agentic/2026-12-01-globals/).

### 🔥 Churn: the library's own cost

Every workload except the 500 KB JSON parse (identical work for every library), 2,000 passes, 4 requests in flight, through a fake `XMLHttpRequest` that is the same for all three. This is what each library adds around the XHR.

| Chromium | Time · ours | Time · unfetch | Time · whatwg-fetch | Garbage · ours | Garbage · unfetch | Garbage · whatwg-fetch | GC pause · ours | GC pause · unfetch | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 41 | **749 ms** | 1,223 ms | 13.65 s | **64 MB** | 90 MB | 157 MB | **28 ms** | 72 ms | 156 ms |
| 45 | **571 ms** | 790 ms | 13.78 s | **75 MB** | 86 MB | 158 MB | **21 ms** | 41 ms | 83 ms |
| 50 | **486 ms** | 579 ms | 14.74 s | **82 MB** | 103 MB | 158 MB | **20 ms** | 37 ms | 117 ms |
| 56 | **549 ms** | 645 ms | 11.96 s | **40 MB** | 69 MB | 122 MB | **40 ms** | 58 ms | 136 ms |
| 61 | **169 ms** | 225 ms | 10.66 s | **29 MB** | 44 MB | 120 MB | **16 ms** | 32 ms | 101 ms |
| 100 | **99 ms** | 125 ms | 8,211 ms | **14 MB** | 24 MB | 51 MB | **3 ms** | 5 ms | 23 ms |

| Chromium | 41 | 45 | 50 | 56 | 61 | 100 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Time vs unfetch** | 1.6× less | 1.4× less | 1.2× less | 1.2× less | 1.3× less | 1.3× less |
| **Garbage vs unfetch** | 1.4× less | 1.1× less | 1.3× less | 1.7× less | 1.5× less | 1.7× less |
| **Time vs whatwg-fetch** | 18.2× less | 24.1× less | 30.3× less | 21.8× less | 63.1× less | 82.9× less |
| **Garbage vs whatwg-fetch** | 2.5× less | 2.1× less | 1.9× less | 3.0× less | 4.1× less | 3.6× less |

### 📦 Binary bodies: `arrayBuffer()` and `blob()`

A 64 KB `application/octet-stream` body read with `arrayBuffer()` and `blob()`, and a JSON body read with `arrayBuffer()`, 2,000 passes, fake `XMLHttpRequest`. unfetch has no `arrayBuffer()`, so only whatwg-fetch is compared.

| Chromium | Time · ours | Time · whatwg-fetch | Garbage · ours | Garbage · whatwg-fetch | GC pause · ours | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|
| 41 | **1,020 ms** | 5,578 ms | **32 MB** | 72 MB | **13 ms** | 70 ms |
| 45 | **666 ms** | 5,164 ms | **30 MB** | 72 MB | **35 ms** | 42 ms |
| 50 | **672 ms** | 5,677 ms | **36 MB** | 76 MB | **42 ms** | 62 ms |
| 56 | **846 ms** | 3,772 ms | **15 MB** | 48 MB | **30 ms** | 53 ms |
| 61 | **1,062 ms** | 3,480 ms | **12 MB** | 44 MB | **19 ms** | 37 ms |
| 100 | **407 ms** | 3,079 ms | **8 MB** | 20 MB | **12 ms** | 18 ms |

### 💸 What `arrayBuffer()` support costs

To pick `responseType` before the body arrives, every request handles one extra `readystatechange` (headers received) and reads `Content-Type`. Against the build without it ([`results/agentic/2026-12-01/`](results/agentic/2026-12-01/), column `fetch-prev`), `churn` is level on time and makes 0–3 MB more garbage on Chromium 45–100, 9 MB on 41.

### ⏱️ Speed: per call, everything included

All seven workloads (including the 500 KB JSON parse), 200 sequential calls each after a warm-up, fake `XMLHttpRequest`. Sum of the seven timings.

| Chromium | ours | unfetch | whatwg-fetch |
|---|---:|---:|---:|
| 41 | **1,368 ms** | 1,420 ms | 6,074 ms |
| 45 | **1,283 ms** | 1,430 ms | 7,596 ms |
| 50 | **1,474 ms** | 1,454 ms | 5,964 ms |
| 56 | **1,510 ms** | 1,534 ms | 5,246 ms |
| 61 | **1,118 ms** | 1,176 ms | 5,150 ms |
| 100 | **238 ms** | 233 ms | 3,544 ms |

With a 500 KB `JSON.parse` in the mix both lean libraries mostly measure the parser: that one workload swings 1.0–1.6 s between runs on the old engines, for both. The other six workloads take ours 13–227 ms and unfetch 14–415 ms. whatwg-fetch is 4–15× slower overall, chiefly its `setTimeout(0)` before every resolve and the `FileReader` behind every `text()`/`json()`.

### 🏋️ Stress: everything, 4 in flight

All seven workloads including the 500 KB JSON parse, 500 passes, 4 requests in flight, fake `XMLHttpRequest`. Three runs.

| Chromium | Time · ours | Time · unfetch | Time · whatwg-fetch | Garbage · ours | Garbage · unfetch | Garbage · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|
| 41 | **3,920 ms** | 3,120 ms | 10.21 s | **839 MB** | 861 MB | 870 MB |
| 45 | **3,136 ms** | 3,851 ms | 9,735 ms | **840 MB** | 843 MB | 869 MB |
| 50 | **3,576 ms** | 3,818 ms | 8,839 ms | **829 MB** | 843 MB | 855 MB |
| 56 | **3,477 ms** | 3,121 ms | 7,983 ms | **816 MB** | 828 MB | 848 MB |
| 61 | **3,118 ms** | 2,865 ms | 8,489 ms | **836 MB** | 842 MB | 873 MB |
| 100 | **588 ms** | 595 ms | 2,430 ms | **224 MB** | 227 MB | 232 MB |

About 800 MB of each column is `JSON.parse` output, the same for every library, and its timing noise (±25% per run) decides the time column between ours and unfetch: ours is ahead on 45 and 50, behind on 41, 56 and 61. Less garbage than unfetch on every engine.

### 🌐 Real network

Real XHR against a local server, `stress-net` (500 passes, 4 in flight). The request itself now dominates, so this is the "does it survive contact" check, not the headline.

| Chromium | ours | unfetch | whatwg-fetch |
|---|---:|---:|---:|
| 41 | **8,318 ms** | 8,479 ms | 17.26 s |
| 45 | **8,084 ms** | 8,226 ms | 17.00 s |
| 50 | **7,464 ms** | 7,686 ms | 17.27 s |
| 56 | **5,480 ms** | 3,525 ms | 15.18 s |
| 61 | **5,968 ms** | 5,970 ms | 15.39 s |
| 100 | **7,320 ms** | 7,486 ms | 9,172 ms |

Ours and unfetch are level within network noise, except Chromium 56, where one of our two runs took 7.0 s against 4.0 s for the other (unfetch: 3.7 and 3.4 s). whatwg-fetch is about 2× slower on every old engine. Over a real network whatwg-fetch shows less JS-heap garbage than either, because it reads bodies as Blobs that live outside the JS heap, then pays for it in time.

### ✅ On-device checks (`verify`)

22 behaviour checks over the real network, on every Chromium above (ours runs a 23rd: the `__polyfilled` marker, which only says whose `fetch` is installed):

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
