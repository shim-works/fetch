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
_Filled from `results/agentic/` after a emulator run._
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
  --tests verify,speed,stress,retention,speed-net,stress-net \
  --out <repo>/results/agentic/<date>
```

Two layers, because a real request takes milliseconds and the library's own work takes microseconds:

- **Isolated** (`speed`, `stress`, `retention`): a fake `XMLHttpRequest`, identical for every library,
  serving the same bytes as the server. Measures only what each library does around the XHR.
- **Real network** (`speed-net`, `stress-net`): against the local server, to show the gap survives a real
  XHR. Add `--libs native` to compare with the engine's own `fetch` where it has one.

Native `fetch`, `Request`, `Response`, `Headers`, `AbortController` and `AbortSignal` are deleted before
each library loads, so every engine runs the polyfill.

`verify` is the on-device check list (`bench/verify.js`). Open
`/frame.html?test=verify&lib=fetch` on a real TV or BrowserStack to run it on Chrome 38 / Safari 7.1.

<br />

---

## License

MIT
