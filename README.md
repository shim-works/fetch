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
Measured in emulator on 2026-12-01: real Chromium 41, 45, 50, 56, 61 and 100, a fresh browser per job, 64 MB JavaScript heap, 80% of one CPU core, two runs per test with the library order swapped (medians). Garbage and GC pauses come from V8's own `--trace-gc` log. Raw data: [`results/agentic/2026-12-01/`](results/agentic/2026-12-01/).

### 🔥 Churn: the library's own cost

Every workload except the 500 KB JSON parse (identical work for every library), 2,000 passes, 4 requests in flight, through a fake `XMLHttpRequest` that is the same for all three. This is what each library adds around the XHR.

| Chromium | Time · ours | Time · unfetch | Time · whatwg-fetch | Garbage · ours | Garbage · unfetch | Garbage · whatwg-fetch | GC pause · ours | GC pause · unfetch | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 41 | **1,204 ms** | 1,404 ms | 14.52 s | **70 MB** | 89 MB | 155 MB | **31 ms** | 172 ms | 158 ms |
| 45 | **562 ms** | 783 ms | 14.10 s | **72 MB** | 87 MB | 158 MB | **20 ms** | 41 ms | 86 ms |
| 50 | **425 ms** | 576 ms | 15.17 s | **80 MB** | 105 MB | 160 MB | **20 ms** | 41 ms | 262 ms |
| 56 | **510 ms** | 620 ms | 13.74 s | **36 MB** | 61 MB | 127 MB | **40 ms** | 60 ms | 307 ms |
| 61 | **166 ms** | 220 ms | 10.83 s | **29 MB** | 44 MB | 122 MB | **15 ms** | 32 ms | 182 ms |
| 100 | **154 ms** | 182 ms | 7,603 ms | **14 MB** | 25 MB | 52 MB | **4 ms** | 6 ms | 22 ms |

| Chromium | 41 | 45 | 50 | 56 | 61 | 100 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Time vs unfetch** | 1.2× less | 1.4× less | 1.4× less | 1.2× less | 1.3× less | 1.2× less |
| **Garbage vs unfetch** | 1.3× less | 1.2× less | 1.3× less | 1.7× less | 1.5× less | 1.7× less |
| **Time vs whatwg-fetch** | 12.1× less | 25.1× less | 35.7× less | 26.9× less | 65.0× less | 49.4× less |
| **Garbage vs whatwg-fetch** | 2.2× less | 2.2× less | 2.0× less | 3.5× less | 4.2× less | 3.6× less |

Chromium 41's time for ours is the median of 1,756 and 651 ms: its first `churn` run was slow, as was unfetch's (1,964 vs 844 ms). Run 2 alone is 651 ms against unfetch's 844 ms.

### 📦 Binary bodies: `arrayBuffer()` and `blob()`

A 64 KB `application/octet-stream` body read with `arrayBuffer()` and `blob()`, and a JSON body read with `arrayBuffer()`, 2,000 passes, fake `XMLHttpRequest`. unfetch has no `arrayBuffer()`, so only whatwg-fetch is compared.

| Chromium | Time · ours | Time · whatwg-fetch | Garbage · ours | Garbage · whatwg-fetch | GC pause · ours | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|
| 41 | **792 ms** | 5,256 ms | **32 MB** | 72 MB | **20 ms** | 68 ms |
| 45 | **616 ms** | 5,389 ms | **30 MB** | 72 MB | **35 ms** | 42 ms |
| 50 | **778 ms** | 5,298 ms | **37 MB** | 76 MB | **44 ms** | 55 ms |
| 56 | **935 ms** | 4,190 ms | **15 MB** | 46 MB | **36 ms** | 86 ms |
| 61 | **1,072 ms** | 3,678 ms | **12 MB** | 44 MB | **20 ms** | 35 ms |
| 100 | **546 ms** | 2,177 ms | **8 MB** | 19 MB | **15 ms** | 15 ms |

### 💸 What `arrayBuffer()` support costs

To pick `responseType` before the body arrives, every request now handles one extra `readystatechange` (headers received) and reads `Content-Type`. `churn` against the build before it (`ab7f527`, column `fetch-prev` in the raw data):

| Chromium | Time · now | Time · before | Garbage · now | Garbage · before |
|---|---:|---:|---:|---:|
| 41 | 1,204 ms | 671 ms | 70 MB | 61 MB |
| 45 | 562 ms | 548 ms | 72 MB | 72 MB |
| 50 | 425 ms | 433 ms | 80 MB | 80 MB |
| 56 | 510 ms | 502 ms | 36 MB | 34 MB |
| 61 | 166 ms | 162 ms | 29 MB | 26 MB |
| 100 | 154 ms | 146 ms | 14 MB | 13 MB |

Level on time (Chromium 41 aside, see above), 0–3 MB more garbage across the whole run on most engines, 9 MB on Chromium 41.

### ⏱️ Speed: per call, everything included

All seven workloads (including the 500 KB JSON parse), 200 sequential calls each after a warm-up, fake `XMLHttpRequest`. Sum of the seven timings.

| Chromium | ours | unfetch | whatwg-fetch |
|---|---:|---:|---:|
| 41 | **1,696 ms** | 1,500 ms | 5,988 ms |
| 45 | **1,289 ms** | 1,573 ms | 7,372 ms |
| 50 | **1,610 ms** | 1,510 ms | 5,524 ms |
| 56 | **1,470 ms** | 1,626 ms | 5,156 ms |
| 61 | **1,033 ms** | 1,040 ms | 5,298 ms |
| 100 | **371 ms** | 374 ms | 3,266 ms |

With a 500 KB `JSON.parse` in the mix both lean libraries mostly measure the parser, and two runs differ by up to 40% on the old engines, so ours and unfetch are level here. whatwg-fetch is 3–9× slower, chiefly its `setTimeout(0)` before every resolve and the `FileReader` behind every `text()`/`json()`.

### 🌐 Real network

Real XHR against a local server, `stress-net` (500 passes, 4 in flight). The request itself now dominates, so this is the "does it survive contact" check, not the headline.

| Chromium | ours | unfetch | whatwg-fetch |
|---|---:|---:|---:|
| 41 | **8,502 ms** | 8,536 ms | 17.27 s |
| 45 | **8,278 ms** | 8,272 ms | 17.77 s |
| 50 | **6,050 ms** | 7,220 ms | 16.97 s |
| 56 | **6,994 ms** | 7,078 ms | 16.04 s |
| 61 | **7,336 ms** | 7,180 ms | 18.89 s |
| 100 | **7,970 ms** | 7,628 ms | 10.74 s |

Ours and unfetch are level within network noise; whatwg-fetch is about 2× slower on every old engine. Over a real network whatwg-fetch shows less JS-heap garbage than either, because it reads bodies as Blobs that live outside the JS heap, then pays for it in time.

### ✅ On-device checks (`verify`)

19 behaviour checks over the real network, on every Chromium above:

| | failed on every Chromium | which |
|---|:---:|---|
| **ours** | **0** | — |
| unfetch | 5 | no `arrayBuffer()` (2 rows); `blob()` of binary is the wrong size and untyped; rejects network errors with the raw `ProgressEvent`, not a `TypeError`; and the `__polyfilled` row, which is ours only |
| whatwg-fetch | 3 | `headers.keys()` / `entries()` are iterators, not unfetch's arrays; and the `__polyfilled` row |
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

unfetch's, plus the spec's constructors and `arrayBuffer()`:

```js
fetch(url | Request, { method, headers, body, credentials })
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
| `clone()` | a second response over the same body |
| `headers.get(name)`, `has(name)` | case-insensitive; repeated names joined with `", "` |
| `headers.keys()`, `entries()` | arrays, lower-case names, first-seen order |

| Headers | Behaviour |
|---|---|
| `new Headers(init)` | from a record, `[name, value]` pairs or another `Headers`; bad names / values throw `TypeError` |
| `get`, `has`, `append`, `set`, `delete`, `forEach` | as the spec; a response's headers are immutable |
| `keys()`, `values()`, `entries()` | arrays (unfetch), not iterators; sorted, except a response's (first-seen order) |

`new Request(url, init)` resolves the URL, normalises the method and keeps `headers`, `credentials`, `mode`
and the body for `fetch()`; `clone()`. `new Response(body, init)` takes a string, `ArrayBuffer`, typed array
or `null` body, `status` (200–599), `statusText` and `headers`, with the readers above. A fetched response
is `instanceof Response`, its headers `instanceof Headers`.

- `headers` in `fetch()` and `Request` may be a record, pairs or a `Headers`.
- `credentials: 'include'` sends cookies cross-origin (`withCredentials`).
- Network errors reject with `TypeError('Network request failed')`; HTTP error statuses resolve.

Bodies are read as binary unless the `Content-Type` is `text/*`, or contains `json`, `xml`, `javascript` or
`x-www-form-urlencoded`. A binary body served with a text type is decoded as text, so `arrayBuffer()` and
`blob()` return its UTF-8 re-encoding, not the original bytes.

**Not supported (yet):** `Request` body readers, `Blob` / `FormData` / `URLSearchParams` bodies in
`new Response()`, `Response.error()` / `redirect()`, `bodyUsed`, `formData()`, streaming bodies,
`AbortController` / `signal`, `mode`, `cache`, `redirect`, `referrer`, `integrity`, Safari 7.0 (no native
`Promise`).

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
