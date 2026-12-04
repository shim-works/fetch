/*
 * fetch(), as the Fetch spec (https://fetch.spec.whatwg.org/), on top of
 * XMLHttpRequest. Headers, Request and Response live in their own files.
 *
 * Built for old engines (Chrome 38, Safari 7.1), where every object made is
 * work for the garbage collector. Per request: one Promise, one XHR, one
 * response object, one headers object, no closures. Everything else lives on
 * prototypes or is shared.
 *
 * The body format is chosen from Content-Type when the headers arrive, the
 * last moment XHR allows it (setting responseType throws once loading starts):
 * text, JSON, XML and the like stay text, so text() and json() read
 * responseText with no extra copy; anything else is read as an ArrayBuffer, so
 * arrayBuffer() and blob() get the exact bytes. A reader that asks for the
 * other form converts.
 *
 * Names are written out in full: the app's bundler shortens local names. The
 * private fields (_source, _xhr, _keys, _map, _requestUrl, _body) are object
 * properties, which minifiers leave as written.
 */
import { Headers } from './headers.js';
import { Request } from './request.js';
import { XhrResponse } from './xhr-response.js';

/*
 * Abort errors, as whatwg-fetch: a DOMException named AbortError where the
 * engine can construct one. Chrome < 46 has DOMException but throws on `new`,
 * so there it's an Error named AbortError.
 *
 * Found out once, at load, without try/catch: the probe throws inside a
 * promise reaction, where a throw only rejects, and the handler is attached
 * before it runs (see json() in response.ts). An abort in the first
 * microtasks after load gets the Error.
 */
let canConstructDOMException = false;
if (typeof DOMException === 'function') {
  Promise.resolve()
    .then(() => new DOMException('', 'AbortError'))
    .then(
      () => {
        canConstructDOMException = true;
      },
      () => {
        // Silent on purpose: this engine can't construct a DOMException (Chrome < 46). That's the answer, not an error.
      },
    );
}

/*
 * PERF: breaking syntax rules here: startRequest, onHeadersReceived and
 * onSettled are module-level helpers, and the request's state rides on its XHR
 * (_resolve, _reject, _requestUrl, _signal, _onAbort, always set in that
 * order) instead of in closures. Each handler is shared and reads the state
 * through `this`, the XHR. As closures per request they cost +8.6 MB garbage,
 * a full GC back, GC pause 10.5 -> 30.1 ms and +30% time (Chromium 41 churn,
 * emulator, medians of 5, 2 Dec 2026). Blink also builds a C++ listener for
 * every new function set as an event handler.
 */

/* XHR at HEADERS_RECEIVED: pick the body format, then stop listening (LOADING fires per chunk). */
const onHeadersReceived = function (this: any): void {
  if (this.readyState !== 2) {
    return;
  }
  this.onreadystatechange = null;
  // A text-like Content-Type (text/*, JSON, XML, JavaScript, form data), or none at all, stays text.
  // Anything else (octet-stream, images, protobuf, DRM licences) is read as bytes.
  const contentType = this.getResponseHeader('content-type');
  if (contentType === null) {
    return;
  }
  const lowerType = contentType.toLowerCase();
  const isTextLike =
    lowerType.indexOf('text/') === 0 ||
    lowerType.indexOf('json') !== -1 ||
    lowerType.indexOf('xml') !== -1 ||
    lowerType.indexOf('javascript') !== -1 ||
    lowerType.indexOf('x-www-form-urlencoded') !== -1;
  if (!isTextLike) {
    this.responseType = 'arraybuffer';
  }
};

/*
 * load, error or abort: exactly one fires, and last, so the handlers can stay
 * set (nothing to clear, nothing captured, no cycle to break). Aborting rejects
 * with the signal's reason, or an Error named AbortError where the engine
 * can't construct a DOMException (Chrome < 46).
 */
const onSettled = function (this: any, event: Event): void {
  const signal = this._signal;
  if (signal !== null) {
    signal.removeEventListener('abort', this._onAbort);
  }
  const eventType = event.type;
  if (eventType === 'load') {
    this._resolve(new (XhrResponse as any)(this, this._requestUrl));
  } else if (eventType === 'error') {
    this._reject(new TypeError('Network request failed'));
  } else if (signal !== null && signal.reason !== undefined) {
    this._reject(signal.reason);
  } else if (canConstructDOMException) {
    this._reject(new DOMException('Aborted', 'AbortError'));
  } else {
    const error = new Error('Aborted');
    error.name = 'AbortError';
    this._reject(error);
  }
};

/*
 * fetch() hands its URL and init to the Promise executor (startRequest) through
 * these two module variables: an executor that closed over them would be a
 * closure and a scope per request (PERF, measured above). They're read into
 * locals first, before any user code (a header getter) could call fetch()
 * again. open(), the headers and send() run inside the executor, so a throw
 * from them rejects the promise, as the spec says.
 */
let pendingUrl: any = null;
let pendingInit: any = null;

const startRequest = (resolve: (value: any) => void, reject: (reason: any) => void): void => {
  let url = pendingUrl;
  const init = pendingInit;
  pendingUrl = null;
  pendingInit = null;
  /*
   * cache: 'no-store' or 'no-cache' on a GET or HEAD, as whatwg-fetch: XHR can't
   * skip the HTTP cache, and TV browsers cache hard, so the URL gets a fresh
   * _=<time> (an existing _= is replaced). Done here, as sent, so Request.url
   * stays as given (the spec). An indexOf walk, no regex.
   */
  const cache = init.cache;
  const isNoCache = cache === 'no-store' || cache === 'no-cache';
  if (isNoCache) {
    const upperMethod = init.method === undefined ? 'GET' : String(init.method).toUpperCase();
    if (upperMethod === 'GET' || upperMethod === 'HEAD') {
      const stamp = '_=' + new Date().getTime();
      let at = url.indexOf('?_=');
      if (at === -1) {
        at = url.indexOf('&_=');
      }
      if (at === -1) {
        const separator = url.indexOf('?') === -1 ? '?' : '&';
        url += separator + stamp;
      } else {
        let end = url.indexOf('&', at + 1);
        if (end === -1) {
          end = url.length;
        }
        url = url.slice(0, at + 1) + stamp + url.slice(end);
      }
    }
  }
  const xhr: any = new XMLHttpRequest();
  const signal = init.signal || null;
  xhr._resolve = resolve;
  xhr._reject = reject;
  xhr._requestUrl = url;
  xhr._signal = signal;
  /*
   * PERF: breaking syntax rules here: bind, not an arrow. An arrow here would
   * capture xhr, and old V8 then allocates a scope for every call of this
   * function, signal or not: the closure cost measured above.
   */
  xhr._onAbort = signal !== null ? xhr.abort.bind(xhr) : null;
  xhr.open(init.method || 'GET', url, true);
  // After open(): open() fires a readystatechange (OPENED) that nothing needs.
  xhr.onreadystatechange = onHeadersReceived;
  xhr.onload = onSettled;
  xhr.onerror = onSettled;
  xhr.onabort = onSettled;
  if (init.credentials === 'include') {
    xhr.withCredentials = true;
  }
  const headers = init.headers;
  const isHeaders = headers instanceof Headers;
  const isConstructedHeaders = isHeaders && (headers as any)._xhr === null;
  if (isConstructedHeaders) {
    // A constructed Headers: its map as it is, names already checked and lower-cased.
    const map = (headers as any)._map;
    for (const name in map) {
      xhr.setRequestHeader(name, map[name]);
    }
  } else if (isHeaders || Array.isArray(headers)) {
    let headersObject: any = headers;
    if (!isHeaders) {
      headersObject = new (Headers as any)(headers);
    }
    const names: string[] = headersObject._names();
    for (let i = 0; i < names.length; i++) {
      xhr.setRequestHeader(names[i], headersObject.get(names[i]));
    }
  } else {
    // unfetch's loop: own and inherited enumerable names, as given.
    for (const name in headers) {
      xhr.setRequestHeader(name, headers[name]);
    }
  }
  if (signal !== null) {
    signal.addEventListener('abort', xhr._onAbort);
  }
  xhr.send(init.body == null ? null : init.body);
};

/* The init for fetch(url) with none given: only ever read, never written. */
const NO_INIT = {};

export const fetch = (input: any, options?: any): Promise<any> => {
  let init = options || NO_INIT;
  let url: string = input;
  /*
   * A Request: its fields, overridden by init. A bad init throws here, at once:
   * a promise rejected before the caller can attach a handler froze Chromium 41
   * (see json() in response.ts).
   */
  if (input instanceof Request) {
    let request: any = input;
    if (options) {
      request = new (Request as any)(input, options);
    }
    url = request.url;
    init = {
      method: request.method,
      headers: request.headers,
      body: request._body,
      credentials: request.credentials,
      cache: request.cache,
      signal: request.signal,
    };
  }
  /*
   * signal, as whatwg-fetch: aborting aborts the XHR and rejects (see onSettled).
   * Already aborted: rejects in a reaction (Chromium 41, see json()).
   */
  const signal = init.signal;
  if (signal && signal.aborted) {
    let reason = signal.reason;
    if (reason === undefined && canConstructDOMException) {
      reason = new DOMException('Aborted', 'AbortError');
    } else if (reason === undefined) {
      reason = new Error('Aborted');
      reason.name = 'AbortError';
    }
    // The handler captures nothing, so fetch() itself needs no scope.
    return Promise.resolve(reason).then((error: any) => {
      throw error;
    });
  }
  /*
   * A GET or HEAD with a body rejects, as the spec says, in a reaction
   * (Chromium 41, see json()). POST and PUT, written as such, skip the check.
   */
  const method = init.method;
  const isPostOrPut = method === 'POST' || method === 'PUT';
  if (init.body != null && !isPostOrPut) {
    const upperMethod = method === undefined ? 'GET' : String(method).toUpperCase();
    if (upperMethod === 'GET' || upperMethod === 'HEAD') {
      // The error is made here and rethrown by a function that captures nothing: a closure over
      // upperMethod would make every fetch() call allocate a scope for it.
      return Promise.resolve(new TypeError('fetch: ' + upperMethod + ' cannot have a body')).then((error: any) => {
        throw error;
      });
    }
  }
  pendingUrl = url;
  pendingInit = init;
  return new Promise(startRequest);
};

/* As whatwg-fetch: a flag libraries check to tell a polyfilled fetch from a native one. */
(fetch as any).polyfill = true;
