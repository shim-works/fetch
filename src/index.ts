/**
 * Runtime polyfill entry. One import at the top of your app:
 *
 *   import '@shim-works/fetch';
 *
 * Installs fetch, Headers, Request and Response on self (the page or a worker),
 * only where the engine has no fetch (Chrome < 42, Safari < 10.1). A native
 * fetch is never replaced or wrapped. It runs straight away, so it's in place
 * before any module imported after this one runs.
 *
 * Want the function without the global? `@shim-works/fetch/ponyfill`.
 */
import { fetch } from './fetch.js';
import { define } from './define.js';
import { Headers } from './headers.js';
import { Request } from './request.js';
import { Response } from './response.js';
import { isSupported } from './is-supported.js';

/*
 * The four go in together, replacing any partial set: an engine with Headers
 * but no fetch (Chrome 40 exposed them to service workers) would hand our
 * fetch a native Headers it can't read.
 *
 * Node (server rendering, test runners) has no self, and either its own fetch
 * or no XHR to build one on, so nothing is installed there.
 */
const hasSelf = typeof self !== 'undefined';
if (hasSelf && !isSupported()) {
  define(self, 'fetch', fetch);
  define(self, 'Headers', Headers);
  define(self, 'Request', Request);
  define(self, 'Response', Response);
}

export { fetch, Headers, Request, Response };
