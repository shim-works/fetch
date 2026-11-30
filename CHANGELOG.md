# Changelog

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
- Benchmarked in emulator against unfetch 5.0.0 and whatwg-fetch 3.6.20 on Chromium 41–100.
