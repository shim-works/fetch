/**
 * Runtime polyfill entry. One import at the top of your app:
 *
 *   import "@shim-works/fetch";
 *
 * Installs fetch (and Headers, Request, Response) on self (the page or a worker) only where the engine has none (Chrome < 42, Safari <
 * 10.1). A native fetch is never replaced or wrapped. Synchronous, so it's in
 * place before any module imported after this one evaluates.
 *
 * Want the function without the global? `@shim-works/fetch/ponyfill`.
 */
import { define } from './define.js';
import { fetch, Headers, isSupported, Request, Response } from './fetch.js';

/*
 * The four go in together, replacing any partial set: an engine with Headers but
 * no fetch (Chrome 40 exposed them to service workers) would hand our fetch a
 * native Headers it can't read.
 */
// Node (server rendering, test runners) has no self, and its own fetch or no XHR to build one on: install nothing there.
if (typeof self !== 'undefined' && !isSupported()) {
  define(self, 'fetch', fetch);
  define(self, 'Headers', Headers);
  define(self, 'Request', Request);
  define(self, 'Response', Response);
}

export { fetch, Headers, Request, Response };
