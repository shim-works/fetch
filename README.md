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
Measured in emulator on 2026-11-30: real Chromium 41, 45, 50, 56, 61 and 100, a fresh browser per job, 64 MB JavaScript heap, 80% of one CPU core, two runs per test with the library order swapped (medians). Garbage and GC pauses come from V8's own `--trace-gc` log. Raw data: [`results/agentic/2026-11-30/`](results/agentic/2026-11-30/).

### 🔥 Churn: the library's own cost

Every workload except the 500 KB JSON parse (identical work for every library), 2,000 passes, 4 requests in flight, through a fake `XMLHttpRequest` that is the same for all three. This is what each library adds around the XHR.

| Chromium | Time · ours | Time · unfetch | Time · whatwg-fetch | Garbage · ours | Garbage · unfetch | Garbage · whatwg-fetch | GC pause · ours | GC pause · unfetch | GC pause · whatwg-fetch |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 41 | **535 ms** | 832 ms | 13.57 s | **60 MB** | 89 MB | 157 MB | **23 ms** | 70 ms | 151 ms |
| 45 | **476 ms** | 736 ms | 13.69 s | **64 MB** | 82 MB | 160 MB | **18 ms** | 37 ms | 85 ms |
| 50 | **419 ms** | 569 ms | 13.62 s | **78 MB** | 102 MB | 161 MB | **18 ms** | 42 ms | 115 ms |
| 56 | **471 ms** | 616 ms | 11.40 s | **31 MB** | 68 MB | 123 MB | **34 ms** | 59 ms | 139 ms |
| 61 | **149 ms** | 214 ms | 10.83 s | **26 MB** | 42 MB | 118 MB | **16 ms** | 35 ms | 101 ms |
| 100 | **108 ms** | 134 ms | 7.89 s | **13 MB** | 22 MB | 51 MB | **3 ms** | 6 ms | 22 ms |

| Chromium | 41 | 45 | 50 | 56 | 61 | 100 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **Time vs unfetch** | 1.6× less | 1.5× less | 1.4× less | 1.3× less | 1.4× less | 1.2× less |
| **Garbage vs unfetch** | 1.5× less | 1.3× less | 1.3× less | 2.2× less | 1.7× less | 1.7× less |
| **Time vs whatwg-fetch** | 25.4× less | 28.8× less | 32.5× less | 24.2× less | 72.5× less | 73.1× less |
| **Garbage vs whatwg-fetch** | 2.6× less | 2.5× less | 2.1× less | 4.0× less | 4.6× less | 3.8× less |

### ⏱️ Speed: per call, everything included

All seven workloads (including the 500 KB JSON parse), 200 sequential calls each after a warm-up, fake `XMLHttpRequest`. Sum of the seven timings.

| Chromium | ours | unfetch | whatwg-fetch |
|---|---:|---:|---:|
| 41 | **715 ms** | 759 ms | 5.70 s |
| 45 | **745 ms** | 777 ms | 7.47 s |
| 50 | **794 ms** | 844 ms | 5.06 s |
| 56 | **734 ms** | 776 ms | 4.55 s |
| 61 | **613 ms** | 561 ms | 4.94 s |
| 100 | **232 ms** | 232 ms | 3.55 s |

Against unfetch this is level to 6% faster, and slower on Chromium 61 (613 vs 561 ms): once a 500 KB `JSON.parse` is in the mix, both lean libraries are mostly measuring the parser. whatwg-fetch is 6–15× slower, chiefly its `setTimeout(0)` before every resolve and the `FileReader` behind every `text()`/`json()`.

### 🌐 Real network

Real XHR against a local server, `stress-net` (500 passes, 4 in flight). The request itself now dominates, so this is the "does it survive contact" check, not the headline.

| Chromium | ours | unfetch | whatwg-fetch |
|---|---:|---:|---:|
| 41 | **7.81 s** | 8.13 s | 16.97 s |
| 45 | **7.76 s** | 8.45 s | 16.53 s |
| 50 | **7.34 s** | 8.29 s | 16.53 s |
| 56 | **5.13 s** | 6.96 s | 15.05 s |
| 61 | **6.31 s** | 5.85 s | 15.62 s |
| 100 | **6.76 s** | 6.00 s | 8.29 s |

Faster than unfetch on 41–56, slower on 61 and 100; with two runs each, network noise is in the same range as the difference. whatwg-fetch is about 2× slower on every old engine. Over a real network whatwg-fetch shows less JS-heap garbage than either, because it reads bodies as Blobs that live outside the JS heap, then pays for it in time.

### ✅ On-device checks (`verify`)

15 behaviour checks over the real network, on every Chromium above:

| | failed on every Chromium | which |
|---|:---:|---|
| **ours** | **0** | — |
| unfetch | 2 | rejects network errors with the raw `ProgressEvent`, not a `TypeError` (and the `__polyfilled` row, which is ours only) |
| whatwg-fetch | 3 | `headers.keys()` / `entries()` are iterators, not unfetch's arrays (and the `__polyfilled` row) |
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

It installs `window.fetch` only where the engine has none (Chrome < 42, Safari < 10.1). A native `fetch` is
never replaced or wrapped.

Want the function without touching globals?

```js
import { fetch } from '@shim-works/fetch/ponyfill';
```

No bundler? `dist/index.global.js` is an ES5 script for a `<script>` tag.

<br />

---

## 🧩 Supported surface

unfetch's, on purpose:

```js
fetch(url, { method, headers, body, credentials })
```

| Response member | Behaviour |
|---|---|
| `ok` | `status` is 2xx |
| `status`, `statusText` | from the XHR |
| `url` | the final URL after redirects; the requested URL where the engine has no `responseURL` (Safari 7.1) |
| `text()` | `Promise<string>` |
| `json()` | `Promise<any>`, rejects on a bad body |
| `blob()` | `Promise<Blob>` built from the text body |
| `clone()` | a second response over the same body |
| `headers.get(name)`, `has(name)` | case-insensitive; repeated names joined with `", "` |
| `headers.keys()`, `entries()` | arrays, lower-case names, first-seen order |

- `credentials: 'include'` sends cookies cross-origin (`withCredentials`).
- Network errors reject with `TypeError('Network request failed')`; HTTP error statuses resolve.

**Not supported (yet):** `Request` / `Response` / `Headers` globals, `arrayBuffer()`, `formData()`,
streaming bodies, `AbortController` / `signal`, `mode`, `cache`, `redirect`, `referrer`, `integrity`,
binary-correct `blob()`, Safari 7.0 (no native `Promise`).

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
  --tests verify,speed,stress,churn,retention,speed-net,stress-net \
  --out <repo>/results/agentic/<date>
```

Two layers, because a real request takes milliseconds and the library's own work takes microseconds:

- **Isolated** (`speed`, `stress`, `churn`, `retention`): a fake `XMLHttpRequest`, identical for every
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
