/**
 * Runtime polyfill entry. One import at the top of your app:
 *
 *   import "@shim-works/fetch";
 *
 * Installs window.fetch only where the engine has none (Chrome < 42, Safari <
 * 10.1). A native fetch is never replaced or wrapped. Synchronous, so it's in
 * place before any module imported after this one evaluates.
 *
 * Want the function without the global? `@shim-works/fetch/ponyfill`.
 */
import { define } from './define.js';
import { fetch, isSupported } from './fetch.js';

if (!isSupported()) define(window, 'fetch', fetch);

export { fetch };
