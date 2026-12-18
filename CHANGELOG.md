# Changelog

## 0.1.0-alpha.5 (2026-12-18)

- README: how to pair it with `@shim-works/abort-controller`. Chrome below 66 has no `AbortController` to pass a `signal` from. The two were tested together on Chromium 41, 43, 49, 56, 61, 66, 73 and 78, and current Chrome (emulator, 18 Dec 2026), loaded in either order. No code changes.

## 0.1.0-alpha.4 (2026-12-07)

- A response's `headers.get()` and `has()` no longer ask the XHR for a header a cross-origin server didn't expose. Chrome logged `Refused to get unsafe header` for each one (seen for `Retry-After` on an LG webOS 3.5 TV and Chromium 44, 2026-12-07). The result is still `null`, as before. Names off the CORS safelist are first looked up in `getAllResponseHeaders()`, read once per response.

## 0.1.0-alpha.3 (2026-12-07)

- The ESM build's shared chunk is lowered to ES5 and checked like the other files. Up to 0.1.0-alpha.2 it kept `let`, `const` and arrow functions, so a bundler that doesn't transpile `node_modules` shipped syntax Chrome 38–44 can't parse.

## 0.1.0-alpha.2 (2026-12-07)

- Reading a body after its request's signal aborted rejects with the abort reason, as native fetch, even when the response had already arrived (whatwg-fetch reads it anyway). Every reader, every read. No cost when the signal isn't aborted: one property read per body read.
- Tests: fetch with both the native AbortController and @shim-works/abort-controller, 19 cases each (reasons, `timeout()`, `any()`, shared signals, chains, listener cleanup).

## 0.1.0-alpha.0 (2026-12-03)

First public alpha. Measured on Chromium 41–100 and a 2017 LG webOS 3.5 TV (Chrome 38).

- The Body mixin on `Request` and `Response`: `bodyUsed`, a second read rejects with `TypeError`, `clone()` of
  a read body throws; `Request` gets `text()` / `json()` / `arrayBuffer()` / `blob()`; `formData()` for
  form-urlencoded bodies.
- `Blob` and `URLSearchParams` bodies; `Content-Type` from the body for `Request` too.
- Source split into one file per class (`headers.ts`, `request.ts`, `response.ts`, `xhr-response.ts`, `fetch.ts`);
  the bundle is the same code.
- `Response.error()`, `Response.redirect()`, `type` and `redirected` (prototype getters, no field per response).
- `Headers`: `null` / non-object init, invalid names in `get` / `has` / `delete`, and values above U+00FF
  throw. `Response`: a bad `statusText`, or a body with 204 / 205 / 304, throws.
- `fetch()`: a `GET` or `HEAD` with a body rejects with `TypeError`.
- `signal` on `fetch()` and `Request`, as whatwg-fetch: aborts the XHR, rejects with an `AbortError` (or the
  signal's `reason`). Aborts no longer reject with `TypeError`. No `AbortController` included.
- An already-aborted signal rejects a microtask late, not in the executor: rejecting early froze Chromium 41.
- `keys()` / `values()` / `entries()` still return arrays, and now also step with `next()`, as
  whatwg-fetch's iterators. No extra garbage (measured).
- whatwg-fetch's behaviour beyond the spec: a `file://` load with status 0 resolves as 200 (packaged
  TV apps reading their own JSON); `cache: 'no-store'` / `'no-cache'` on a GET or HEAD adds `_=<time>` to the
  URL as sent (`Request.url` stays as given, and `Request` has `cache`); `Headers` is iterable where the
  engine has `Symbol`; `fetch.polyfill` is `true`; a FormData body is kept, `formData()` returns it and the
  other readers reject. No cost in the churn test (measured, order swapped).
- Abort errors are a `DOMException` named `AbortError` where the engine can construct one, as whatwg-fetch
  (an `Error` named `AbortError` on Chrome < 46). A signal's own `reason` still wins.
- `Request.referrer`, as the spec: `about:client` by default, a same-origin URL resolved, any other
  `about:client`.
- No closures per request: a request's state rides on its XHR and the handlers are shared, set once
  `open()` has run, and left in place on settle. `url` and `headers` on fetched responses are prototype
  getters, made when read. On Chromium 41 (emulator churn, medians of 5): 899 ms to about 620 ms, 76.2 MB
  to 69.4 MB of garbage, GC pause 33 ms to 10.5 ms, and no full GC during the run.

## 0.1.0-alpha.0

- First release. `fetch()` with unfetch 5's surface for Chrome 38+ / Safari 7.1+: installs only where the
  engine has no `fetch`; `@shim-works/fetch/ponyfill` for the function without the global.
- One object per response with prototype methods, headers parsed lazily without regex, text bodies,
  handlers released on settle. Network errors, timeouts and aborts reject with a `TypeError`.
- `arrayBuffer()`, and a typed, binary-correct `blob()`: the `Content-Type` picks `responseType` when headers
  arrive. Text types keep `responseText`; `arrayBuffer()` of text is its UTF-8 bytes.
- `Headers`, `Request` and `Response` constructors, installed with `fetch`. `fetch()` takes a `Request`, and
  `Headers` or pairs as `headers`. Fetched responses share `Response.prototype`; their headers stay lazy
  views over the XHR.
- `json()` parses in a promise reaction: on Chromium 41 a promise rejected before it has a handler froze
  the renderer.
- Built files are ES5 and load with no `Symbol` (Safari 7.1/8), both checked on every build.
- Benchmarked in an emulator against unfetch 5.0.0 and whatwg-fetch 3.6.20 on Chromium 41–100.
