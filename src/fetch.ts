/**
 * Spec: https://fetch.spec.whatwg.org/. fetch(), Headers, Request and Response
 * with the Body mixin (text / json / arrayBuffer / blob / formData, bodyUsed),
 * signal, Response.error() / redirect(); instanceof holds for fetched responses
 * and their headers.
 *
 * Built for old engines (Chrome 38, Safari 7.1) where every allocation is
 * collector work. Per request: one Promise, one XHR, no closures, one
 * response object, one headers object. Everything else lives on prototypes.
 *
 * Body format is chosen from Content-Type when the headers arrive, the last
 * moment XHR allows it (responseType throws once loading starts): text, JSON,
 * XML and friends stay text, so text() and json() read responseText with no
 * extra copy; anything else is read as an ArrayBuffer, so arrayBuffer() and
 * blob() get the exact bytes. A reader that asks for the other form converts.
 *
 * Names are written out; the consumer's bundler shortens locals. Private fields
 * (_source, _xhr, _keys, _map, _requestUrl, _body) are properties, which
 * minifiers keep as written.
 */

/** Read the native off self (the page or a worker): the bare name resolves to this module's own export. */
export const isSupported = (): boolean => typeof (self as any).fetch === 'function';

/*
 * Abort errors, as whatwg-fetch: a DOMException named AbortError where the
 * engine can construct one. Chrome < 46 has DOMException but throws on `new`,
 * so there it's an Error named AbortError. Found out once, at load, without
 * try/catch: the probe throws in a promise reaction, where a throw is only a
 * rejection, and its handler is on before it runs (see json()). An abort in the
 * first microtasks after load gets the Error.
 */
let canConstructDOMException = false;
if (typeof DOMException === 'function') {
  Promise.resolve()
    .then(() => new DOMException('', 'AbortError'))
    .then(
      () => {
        canConstructDOMException = true;
      },
      () => undefined,
    );
}

/* One native TextEncoder / TextDecoder each, made on first use. */
let encoder: any = null;
let decoder: any = null;

/**
 * One Headers class, two backings, one hidden class (fields set in the same
 * order, the response path assigns _xhr after construction):
 *   - a response's headers point at the XHR (_xhr): get/has go straight to
 *     getResponseHeader, which is case-insensitive and joins repeated names with
 *     ', ' natively; keys() parses the raw block once, on first call. Immutable,
 *     as the spec's "response" guard.
 *   - a constructed Headers keeps its own map (_map), lower-cased names, values
 *     joined with ', ' on append, made on first write.
 */
export function Headers(this: any, init?: any) {
  this._xhr = null;
  this._keys = null;
  this._map = null;
  if (init === undefined) {
    return;
  }
  if (init === null || (typeof init !== 'object' && typeof init !== 'function')) {
    throw new TypeError('Headers: init must be an object');
  }
  if (init instanceof Headers) {
    const names: string[] = (init as any)._names();
    for (let i = 0; i < names.length; i++) {
      this.append(names[i], (init as any).get(names[i]));
    }
  } else if (Array.isArray(init)) {
    for (let i = 0; i < init.length; i++) {
      const pair = init[i];
      if (pair.length !== 2) {
        throw new TypeError('Headers: each pair needs a name and a value');
      }
      this.append(pair[0], pair[1]);
    }
  } else {
    for (const name in init) {
      if (Object.prototype.hasOwnProperty.call(init, name)) {
        this.append(name, init[name]);
      }
    }
  }
}

const headersPrototype: any = Headers.prototype;

/*
 * The one name check (a token, as the spec; TypeError otherwise), a charCode
 * walk, no regex. has / append / set / delete validate by calling get(). A
 * response's headers skip it: getResponseHeader takes any name, the hot path.
 */
headersPrototype.get = function (name: string): string | null {
  if (this._xhr !== null) {
    return this._xhr.getResponseHeader(name);
  }
  const key = String(name).toLowerCase();
  if (key === '') {
    throw new TypeError('Headers: empty name');
  }
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    if (!((code >= 97 && code <= 122) || (code >= 48 && code <= 57) || "!#$%&'*+-.^_`|~".indexOf(key.charAt(i)) !== -1)) {
      throw new TypeError('Headers: invalid name ' + name);
    }
  }
  const map = this._map;
  return map !== null && key in map ? map[key] : null;
};

headersPrototype.has = function (name: string): boolean {
  if (this._xhr !== null) {
    return this._xhr.getResponseHeader(name) !== null;
  }
  return this.get(name) !== null;
};

/* The one write path. Value: a ByteString with no NUL, CR or LF, as the spec. */
headersPrototype.append = function (name: string, value: string): void {
  if (this._xhr !== null) {
    throw new TypeError('Headers: immutable');
  }
  const previous = this.get(name);
  const text = String(value);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0 || code === 10 || code === 13 || code > 255) {
      throw new TypeError('Headers: invalid value for ' + name);
    }
  }
  const map = this._map || (this._map = Object.create(null));
  map[String(name).toLowerCase()] = previous === null ? text : previous + ', ' + text;
};

/* append() checks name and value before anything changes; then the value replaces. */
headersPrototype.set = function (name: string, value: string): void {
  this.append(name, value);
  this._map[String(name).toLowerCase()] = String(value);
};

headersPrototype['delete'] = function (name: string): void {
  if (this._xhr !== null) {
    throw new TypeError('Headers: immutable');
  }
  if (this.get(name) !== null) {
    delete this._map[String(name).toLowerCase()];
  }
};

/*
 * The names, lower-cased, each once: what keys / values / entries / forEach
 * walk. A response's: first-seen order, an indexOf walk over the raw block instead of
 * unfetch's toLowerCase-the-whole-block + regex replace with a callback per line,
 * cached. Lines end in CRLF per the XHR spec; a bare LF is handled too (the CR is
 * never part of a name, it sits after the value). Constructed: sorted, as the spec.
 */
headersPrototype._names = function (): string[] {
  if (this._xhr === null) {
    return this._map === null ? [] : Object.keys(this._map).sort();
  }
  if (this._keys !== null) {
    return this._keys;
  }
  const raw: string = this._xhr.getAllResponseHeaders() || '';
  const names: string[] = [];
  let start = 0;
  while (start < raw.length) {
    let end = raw.indexOf('\n', start);
    if (end === -1) {
      end = raw.length;
    }
    const colon = raw.indexOf(':', start);
    if (colon !== -1 && colon < end && colon > start) {
      const name = raw.slice(start, colon).toLowerCase();
      if (names.indexOf(name) === -1) {
        names.push(name);
      }
    }
    start = end + 1;
  }
  this._keys = names;
  return names;
};

/*
 * keys / values / entries return arrays, as unfetch, that also step like
 * whatwg-fetch's iterators: `headers.entries().next()` works, and for-of, spread
 * and indexing work as on any array. next() lives on one shared prototype (an
 * Array.prototype child) that each returned array is switched to: no per-call
 * descriptors (Object.defineProperties allocates them on old V8). The cursor is
 * made on the first next(), non-enumerable, so arrays only indexed never get one
 * and for-in sees only indexes. Every call returns a fresh array.
 */
const iteratorNext = function (this: any): { value: any; done: boolean } {
  if (this._at === undefined) {
    Object.defineProperty(this, '_at', { value: 0, writable: true });
  }
  const at = this._at;
  if (at < this.length) {
    this._at = at + 1;
    return { value: this[at], done: false };
  }
  return { value: undefined, done: true };
};
const steppingArrayPrototype = Object.create(Array.prototype);
Object.defineProperty(steppingArrayPrototype, 'next', { value: iteratorNext });

/*
 * A fresh array per call, so two walks never share a cursor: a constructed
 * Headers' names already are one, a response's cached list is copied. (Handing
 * the cached list out as is measured no faster on Chromium 41.)
 */
headersPrototype.keys = function (): string[] {
  const names: string[] = this._names();
  const out: any = this._xhr === null ? names : names.slice();
  out.__proto__ = steppingArrayPrototype;
  return out;
};

headersPrototype.values = function (): string[] {
  const names: string[] = this._names();
  const out: string[] = [];
  for (let i = 0; i < names.length; i++) {
    out.push(this.get(names[i]));
  }
  (out as any).__proto__ = steppingArrayPrototype;
  return out;
};

headersPrototype.entries = function (): Array<[string, string]> {
  const names: string[] = this._names();
  const out: Array<[string, string]> = [];
  for (let i = 0; i < names.length; i++) {
    out.push([names[i], this.get(names[i])]);
  }
  (out as any).__proto__ = steppingArrayPrototype;
  return out;
};

/* for-of over the Headers itself, as whatwg-fetch, where the engine has Symbol (not Safari 7.1-8). */
if (typeof Symbol === 'function' && Symbol.iterator) {
  headersPrototype[Symbol.iterator] = headersPrototype.entries;
}

headersPrototype.forEach = function (callback: (value: string, name: string, headers: any) => void, thisArg?: any): void {
  const names: string[] = this._names();
  for (let i = 0; i < names.length; i++) {
    callback.call(thisArg, this.get(names[i]), names[i], this);
  }
};

/* Resolves a relative URL against the page, as the spec's Request does. Made on first use. */
let anchor: any = null;

/*
 * A worker has no document, so no <a> to resolve URLs with: the same three
 * members over URL, made only there. Resolves against the worker's location.
 */
function UrlAnchor(this: any) {
  this._url = null;
}
Object.defineProperty(UrlAnchor.prototype, 'href', {
  get: function (this: any): string {
    return this._url.href;
  },
  set: function (this: any, value: string) {
    this._url = new URL(value, self.location.href);
  },
});
Object.defineProperty(UrlAnchor.prototype, 'protocol', {
  get: function (this: any): string {
    return this._url.protocol;
  },
});

/*
 * The null body, one for every Request and Response without a body: never
 * "used" (bodyUsed stays false, as the spec), reads give '' / empty bytes.
 */
const EMPTY = { responseType: '', responseText: '', response: null, _shared: false };

/*
 * Not inlined, on purpose: a closure inside text() / arrayBuffer() makes every
 * call of them allocate a scope for it (old V8 makes it on entry, blob or not).
 * A Blob body through a FileReader, constructed responses only.
 */
const readBlob = (blob: Blob, asText: boolean): Promise<any> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    if (asText) {
      reader.readAsText(blob);
    } else {
      reader.readAsArrayBuffer(blob);
    }
  });

/**
 * url, method, headers, credentials, mode, signal, the body readers and
 * bodyUsed. No cache, redirect, referrer or integrity. Methods the spec normalises
 * are upper-cased; any other is kept as given.
 *
 * A body goes through the Response constructor, which is the one place bodies
 * are read in and typed: the holder and Content-Type come back from it. The raw
 * body stays on _body for fetch() to send as given. Construction only, never per
 * request: fetch(url, init) makes no Request.
 */
export function Request(this: any, input: any, init?: any) {
  const source: any = input instanceof Request ? input : null;
  const options = init || {};
  let url: string = source !== null ? source.url : String(input);
  if (source === null) {
    (anchor || (anchor = typeof document !== 'undefined' ? document.createElement('a') : new (UrlAnchor as any)())).href = url;
    url = anchor.href;
  }
  let method: string = options.method !== undefined ? String(options.method) : source !== null ? source.method : 'GET';
  const upperMethod = method.toUpperCase();
  if (
    upperMethod === 'GET' ||
    upperMethod === 'HEAD' ||
    upperMethod === 'POST' ||
    upperMethod === 'PUT' ||
    upperMethod === 'DELETE' ||
    upperMethod === 'OPTIONS'
  ) {
    method = upperMethod;
  }
  const body = options.body !== undefined ? options.body : source !== null ? source._body : null;
  if (body != null && (method === 'GET' || method === 'HEAD')) {
    throw new TypeError('Request: ' + method + ' cannot have a body');
  }
  let headers = new (Headers as any)(options.headers !== undefined ? options.headers : source !== null ? source.headers : undefined);
  let holder: any = EMPTY;
  if (body != null) {
    const typed = new (Response as any)(body, { headers: headers });
    headers = typed.headers;
    holder = typed._source;
  }
  this.url = url;
  this.method = method;
  this.headers = headers;
  this.credentials = options.credentials || (source !== null ? source.credentials : 'same-origin');
  this.mode = options.mode || (source !== null ? source.mode : 'cors');
  this.cache = options.cache || (source !== null ? source.cache : 'default');
  // referrer, as the spec: '' and 'about:client' as given; a URL resolved, kept when same-origin, else about:client.
  let referrer = source !== null ? source.referrer : 'about:client';
  if (options.referrer !== undefined) {
    referrer = String(options.referrer);
    if (referrer !== '' && referrer !== 'about:client') {
      (anchor || (anchor = typeof document !== 'undefined' ? document.createElement('a') : new (UrlAnchor as any)())).href = referrer;
      referrer = anchor.href.indexOf(self.location.protocol + '//' + self.location.host + '/') === 0 ? anchor.href : 'about:client';
    }
  }
  this.referrer = referrer;
  // The given signal (null drops the source Request's), the source Request's, or a fresh one where the engine has AbortController.
  const NativeAbortController = (self as any).AbortController;
  const givenSignal = options.signal !== undefined ? options.signal : source !== null ? source.signal : null;
  this.signal = givenSignal || (NativeAbortController ? new NativeAbortController().signal : undefined);
  this._body = body;
  this._source = holder;
  this.bodyUsed = false;
}

(Request.prototype as any).clone = function (): any {
  if (this.bodyUsed) {
    throw new TypeError('Request: body already read');
  }
  return new (Request as any)(this);
};

/**
 * Plain data props for what unfetch exposes as data; methods on the prototype,
 * where unfetch builds 7 closures and 2 objects per response (and again per clone()).
 * `url` falls back to the requested URL, as passed, where the engine has no
 * responseURL (Safari 7.1); unfetch reports undefined there.
 *
 * Shares Response.prototype, so a fetched response is `instanceof Response`
 * without the public constructor's body handling on the hot path. Its own hidden
 * class (V8 and JSC root one per constructor), so the readers see three shapes:
 * fetched, constructed, Request. Keep it under four, where old V8's inline caches
 * go megamorphic.
 *
 * url and headers are prototype getters, as the spec: a fetched response makes
 * them when read, so one only ever .json()'d never builds the responseURL string
 * or a Headers object. Same fields, same order, as Response's.
 */
function XhrResponse(this: any, xhr: XMLHttpRequest, requestUrl: string) {
  let status = xhr.status;
  // As whatwg-fetch: a file:// load (a packaged TV app's own JSON) reports status 0; it loaded, so 200.
  // Resolved first, so a relative URL inside a file:// app counts. Never reached for an http response.
  if (status < 200 || status > 599) {
    (anchor || (anchor = typeof document !== 'undefined' ? document.createElement('a') : new (UrlAnchor as any)())).href = requestUrl;
    if (anchor.protocol === 'file:') {
      status = 200;
    }
  }
  this._source = xhr;
  this._requestUrl = requestUrl;
  this._headers = null;
  this.ok = status >= 200 && status < 300;
  this.status = status;
  this.statusText = xhr.statusText;
  this.bodyUsed = false;
}

/**
 * new Response(body, init). The body goes in an XHR-shaped holder (responseType,
 * responseText, response), so the readers below serve both kinds unchanged.
 * Bodies, as the spec: null; a string (text/plain;charset=UTF-8 unless typed);
 * an ArrayBuffer or a view of one (copied); a Blob (typed from its type, read
 * through a FileReader); URLSearchParams (form-urlencoded); anything else as
 * String(body).
 */
export function Response(this: any, body?: any, init?: any) {
  const options = init || {};
  const status = options.status === undefined ? 200 : options.status | 0;
  if (status < 200 || status > 599) {
    throw new RangeError('Response: status ' + options.status + ' is not 200-599');
  }
  if (body != null && (status === 204 || status === 205 || status === 304)) {
    throw new TypeError('Response: status ' + status + ' cannot have a body');
  }
  const statusText = options.statusText === undefined ? '' : String(options.statusText);
  for (let i = 0; i < statusText.length; i++) {
    const code = statusText.charCodeAt(i);
    if (code === 10 || code === 13 || code > 255) {
      throw new TypeError('Response: invalid statusText');
    }
  }
  const headers = new (Headers as any)(options.headers);
  let holder: any;
  if (body == null) {
    holder = EMPTY;
  } else if (body instanceof ArrayBuffer) {
    holder = { responseType: 'arraybuffer', responseText: '', response: body.slice(0), _shared: false };
  } else if (body.buffer instanceof ArrayBuffer) {
    holder = {
      responseType: 'arraybuffer',
      responseText: '',
      response: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
      _shared: false,
    };
  } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
    // Kept as is, as whatwg-fetch: formData() hands it back, fetch() sends it (XHR writes the multipart).
    holder = { responseType: 'formdata', responseText: '', response: body, _shared: false };
  } else if (body instanceof Blob) {
    holder = { responseType: 'blob', responseText: '', response: body, _shared: false };
    if (body.type !== '' && !headers.has('content-type')) {
      headers.set('content-type', body.type);
    }
  } else {
    const isParams = typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams;
    holder = { responseType: '', responseText: String(body), response: null, _shared: false };
    if (!headers.has('content-type')) {
      headers.set('content-type', isParams ? 'application/x-www-form-urlencoded;charset=UTF-8' : 'text/plain;charset=UTF-8');
    }
  }
  this._source = holder;
  this._requestUrl = null;
  this._headers = headers;
  this.ok = status >= 200 && status < 300;
  this.status = status;
  this.statusText = statusText;
  this.bodyUsed = false;
}

const responsePrototype: any = Response.prototype;
XhrResponse.prototype = responsePrototype;

/* url and headers, made when read (see XhrResponse). A constructed response has no URL. */
Object.defineProperty(responsePrototype, 'url', {
  configurable: true,
  get: function (this: any): string {
    return this._requestUrl === null ? '' : this._source.responseURL || this._requestUrl;
  },
});
Object.defineProperty(responsePrototype, 'headers', {
  configurable: true,
  get: function (this: any): any {
    if (this._headers === null) {
      this._headers = new (Headers as any)();
      this._headers._xhr = this._source;
    }
    return this._headers;
  },
});

/*
 * Getters on the prototype, no field per response, worked out only when read.
 * type: 'default' for a constructed response, 'error' for Response.error() (the
 * one constructed response with status 0), 'basic' for a same-origin (or
 * data:) fetched one, 'cors' otherwise. redirected: the final URL isn't the
 * requested one (false where the engine has no responseURL, Safari 7.1).
 */
Object.defineProperty(responsePrototype, 'type', {
  configurable: true,
  get: function (this: any): string {
    if (this._requestUrl === null) {
      return this.status === 0 ? 'error' : 'default';
    }
    const location = self.location;
    const sameOrigin = this.url.indexOf(location.protocol + '//' + location.host + '/') === 0;
    return sameOrigin || this.url.indexOf('data:') === 0 ? 'basic' : 'cors';
  },
});
Object.defineProperty(responsePrototype, 'redirected', {
  configurable: true,
  get: function (this: any): boolean {
    const finalUrl = this._requestUrl === null ? '' : this._source.responseURL;
    if (!finalUrl) {
      return false;
    }
    (anchor || (anchor = typeof document !== 'undefined' ? document.createElement('a') : new (UrlAnchor as any)())).href = this._requestUrl;
    const askedUrl: string = anchor.href;
    const hash = askedUrl.indexOf('#');
    return (hash === -1 ? askedUrl : askedUrl.slice(0, hash)) !== finalUrl;
  },
});

/*
 * Every reader starts the same way: a body reads once (bodyUsed, then a
 * TypeError), except the null body, which is never used. The rejection happens
 * in a reaction, after the caller's handler is on (see json()).
 * A Blob body is read through a FileReader; constructed responses only.
 */
responsePrototype.text = function (): Promise<string> {
  const source: any = this._source;
  if (source !== EMPTY) {
    if (this.bodyUsed) {
      return Promise.resolve().then(() => {
        throw new TypeError('Body already read');
      });
    }
    this.bodyUsed = true;
  }
  // Read once: on an XHR each read is a call into the engine.
  const responseType = source.responseType;
  if (responseType === '') {
    return Promise.resolve(source.responseText);
  }
  if (responseType === 'blob') {
    return readBlob(source.response, true);
  }
  if (responseType === 'formdata') {
    return Promise.resolve(new TypeError('Body: a FormData body reads only as formData()')).then((error: any) => {
      throw error;
    });
  }
  const bytes = new Uint8Array(source.response);
  const NativeTextDecoder = (self as any).TextDecoder;
  if (NativeTextDecoder) {
    return Promise.resolve((decoder || (decoder = new NativeTextDecoder())).decode(bytes));
  }
  /*
   * inlined: the WHATWG UTF-8 decoder (replacement mode, as TextDecoder), for
   * Safari 7.1-10.0. A bad sequence becomes one U+FFFD and the offending byte
   * is looked at again. Code units are flushed through String.fromCharCode in
   * 8 K chunks, under any engine's argument limit.
   */
  let decoded = '';
  const units: number[] = [];
  let needed = 0;
  let seen = 0;
  let codePoint = 0;
  let lower = 0x80;
  let upper = 0xbf;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (needed === 0) {
      if (byte <= 0x7f) {
        units.push(byte);
      } else if (byte >= 0xc2 && byte <= 0xdf) {
        needed = 1;
        codePoint = byte & 0x1f;
      } else if (byte >= 0xe0 && byte <= 0xef) {
        if (byte === 0xe0) {
          lower = 0xa0;
        }
        if (byte === 0xed) {
          upper = 0x9f;
        }
        needed = 2;
        codePoint = byte & 0xf;
      } else if (byte >= 0xf0 && byte <= 0xf4) {
        if (byte === 0xf0) {
          lower = 0x90;
        }
        if (byte === 0xf4) {
          upper = 0x8f;
        }
        needed = 3;
        codePoint = byte & 0x7;
      } else {
        units.push(0xfffd);
      }
    } else if (byte < lower || byte > upper) {
      needed = seen = codePoint = 0;
      lower = 0x80;
      upper = 0xbf;
      units.push(0xfffd);
      i--;
    } else {
      lower = 0x80;
      upper = 0xbf;
      codePoint = (codePoint << 6) | (byte & 0x3f);
      if (++seen === needed) {
        if (codePoint > 0xffff) {
          codePoint -= 0x10000;
          units.push(0xd800 + (codePoint >> 10), 0xdc00 + (codePoint & 0x3ff));
        } else {
          units.push(codePoint);
        }
        needed = seen = codePoint = 0;
      }
    }
    if (units.length >= 8192) {
      decoded += String.fromCharCode.apply(null, units);
      units.length = 0;
    }
  }
  if (needed !== 0) {
    units.push(0xfffd);
  }
  return Promise.resolve(units.length ? decoded + String.fromCharCode.apply(null, units) : decoded);
};

/*
 * Parse in a reaction, so a bad body rejects a promise that already has the
 * caller's handler. On Chromium 41 (emulator, Electron 0.24) a promise that
 * rejects before any handler is attached froze the renderer: both
 * `new Promise(r => r(JSON.parse(t)))` and `try/catch + Promise.reject(e)` hung
 * bench/verify.js there. Two promises, no closure, no try/catch.
 */
responsePrototype.json = function (): Promise<any> {
  return this.text().then(JSON.parse);
};

/*
 * Bytes as received when the XHR read them as bytes; the UTF-8 encoding of the
 * text otherwise. A response with no clones hands out the XHR's own buffer, no
 * copy (the common case: one license, one read). Once clone() has shared the
 * XHR, every read gets its own copy, so one reader mutating or transferring its
 * buffer can't reach into another's.
 */
responsePrototype.arrayBuffer = function (): Promise<ArrayBuffer> {
  const source: any = this._source;
  if (source !== EMPTY) {
    if (this.bodyUsed) {
      return Promise.resolve().then(() => {
        throw new TypeError('Body already read');
      });
    }
    this.bodyUsed = true;
  }
  const responseType = source.responseType;
  if (responseType === 'arraybuffer') {
    return Promise.resolve(source._shared ? source.response.slice(0) : source.response);
  }
  if (responseType === 'blob') {
    return readBlob(source.response, false);
  }
  if (responseType === 'formdata') {
    return Promise.resolve(new TypeError('Body: a FormData body reads only as formData()')).then((error: any) => {
      throw error;
    });
  }
  const text: string = source.responseText;
  const NativeTextEncoder = (self as any).TextEncoder;
  if (NativeTextEncoder) {
    return Promise.resolve((encoder || (encoder = new NativeTextEncoder())).encode(text).buffer as ArrayBuffer);
  }
  /*
   * inlined: WHATWG UTF-8 encode (as TextEncoder), for Safari 7.1-10.0. Lone
   * surrogates become U+FFFD (EF BF BD). Sized first, then filled.
   */
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      size += 1;
    } else if (code < 0x800) {
      size += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      size += 4;
      i++;
    } else {
      size += 3;
    }
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code < 0x80) {
      out[at++] = code;
    } else if (code < 0x800) {
      out[at++] = 0xc0 | (code >> 6);
      out[at++] = 0x80 | (code & 0x3f);
    } else {
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
        code = 0x10000 + ((code - 0xd800) << 10) + (text.charCodeAt(++i) - 0xdc00);
        out[at++] = 0xf0 | (code >> 18);
        out[at++] = 0x80 | ((code >> 12) & 0x3f);
      } else {
        if (code >= 0xd800 && code <= 0xdfff) {
          code = 0xfffd;
        }
        out[at++] = 0xe0 | (code >> 12);
      }
      out[at++] = 0x80 | ((code >> 6) & 0x3f);
      out[at++] = 0x80 | (code & 0x3f);
    }
  }
  return Promise.resolve(out.buffer as ArrayBuffer);
};

/* Typed from Content-Type, as the spec's blob(). Bytes, text or the Blob, as held. */
responsePrototype.blob = function (): Promise<Blob> {
  const source: any = this._source;
  if (source !== EMPTY) {
    if (this.bodyUsed) {
      return Promise.resolve().then(() => {
        throw new TypeError('Body already read');
      });
    }
    this.bodyUsed = true;
  }
  if (source.responseType === 'formdata') {
    return Promise.resolve(new TypeError('Body: a FormData body reads only as formData()')).then((error: any) => {
      throw error;
    });
  }
  const type = this.headers.get('content-type') || '';
  return Promise.resolve(new Blob([source.responseType === '' ? source.responseText : source.response], { type: type }));
};

/*
 * application/x-www-form-urlencoded bodies, as whatwg-fetch: '+' is a space,
 * names and values percent-decoded (a bad escape rejects, in the reaction).
 * Not yet: multipart/form-data bodies.
 */
responsePrototype.formData = function (): Promise<FormData> {
  const source: any = this._source;
  if (source.responseType === 'formdata') {
    if (this.bodyUsed) {
      return Promise.resolve().then(() => {
        throw new TypeError('Body already read');
      });
    }
    this.bodyUsed = true;
    return Promise.resolve(source.response);
  }
  return this.text().then((text: string) => {
    const form = new FormData();
    const pairs = text.split('&');
    for (let i = 0; i < pairs.length; i++) {
      if (pairs[i] === '') {
        continue;
      }
      const pair = pairs[i].split('+').join(' ');
      const equals = pair.indexOf('=');
      const name = decodeURIComponent(equals === -1 ? pair : pair.slice(0, equals));
      form.append(name, equals === -1 ? '' : decodeURIComponent(pair.slice(equals + 1)));
    }
    return form;
  });
};

/* The body is re-readable underneath, so a clone just shares it. */
responsePrototype.clone = function (): any {
  if (this.bodyUsed) {
    throw new TypeError('Response: body already read');
  }
  const source: any = this._source;
  if (source !== EMPTY) {
    source._shared = true;
  }
  if (this._requestUrl === null) {
    const copy = new (Response as any)(null, this);
    copy._source = source;
    return copy;
  }
  const copy = new (XhrResponse as any)(source, this._requestUrl);
  if (this._headers !== null) {
    copy.headers._keys = this._headers._keys;
  }
  return copy;
};

/* Response.error(): status 0 (so type 'error'), no headers and immutable ones. */
(Response as any).error = (): any => {
  const errorResponse = new (Response as any)();
  errorResponse.ok = false;
  errorResponse.status = 0;
  errorResponse.headers._xhr = { getResponseHeader: () => null, getAllResponseHeaders: () => '' };
  return errorResponse;
};

/* Response.redirect(url, status = 302): Location is the URL resolved against the page. */
(Response as any).redirect = (url: string, status?: number): any => {
  const redirectStatus = status === undefined ? 302 : status;
  if (redirectStatus !== 301 && redirectStatus !== 302 && redirectStatus !== 303 && redirectStatus !== 307 && redirectStatus !== 308) {
    throw new RangeError('Response.redirect: status ' + redirectStatus + ' is not a redirect');
  }
  (anchor || (anchor = typeof document !== 'undefined' ? document.createElement('a') : new (UrlAnchor as any)())).href = String(url);
  return new (Response as any)(null, { status: redirectStatus, headers: { location: anchor.href } });
};

/* Request reads its body as Response does: the same functions. */
const requestPrototype: any = Request.prototype;
requestPrototype.text = responsePrototype.text;
requestPrototype.json = responsePrototype.json;
requestPrototype.arrayBuffer = responsePrototype.arrayBuffer;
requestPrototype.blob = responsePrototype.blob;
requestPrototype.formData = responsePrototype.formData;

/*
 * No closure per request. A request's state rides on its XHR (_resolve,
 * _reject, _requestUrl, _signal, _onAbort, set in that order, one shape), and
 * the handlers below are shared: they read it through `this`, the XHR. A fresh
 * handler per request would cost two closures and two scopes, and Blink makes a
 * C++ listener for every new function set as an event handler.
 */

/* XHR at HEADERS_RECEIVED: pick the body format, then stop listening (LOADING fires per chunk). */
const onHeadersReceived = function (this: any): void {
  if (this.readyState !== 2) {
    return;
  }
  this.onreadystatechange = null;
  // inlined: text-like Content-Type (text/*, JSON, XML, JavaScript, form
  // data) or none at all stays text; anything else (octet-stream, images,
  // protobuf, DRM licences) is bytes.
  const contentType = this.getResponseHeader('content-type');
  if (contentType !== null) {
    const lowerType = contentType.toLowerCase();
    if (
      lowerType.indexOf('text/') !== 0 &&
      lowerType.indexOf('json') === -1 &&
      lowerType.indexOf('xml') === -1 &&
      lowerType.indexOf('javascript') === -1 &&
      lowerType.indexOf('x-www-form-urlencoded') === -1
    ) {
      this.responseType = 'arraybuffer';
    }
  }
};

/*
 * load / error / abort: exactly one fires, last, so the handlers stay set (no
 * clearing, nothing captured, no cycle to break). Aborting rejects with the
 * signal's reason, or an Error named AbortError: Chrome < 46 can't construct a
 * DOMException.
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
 * fetch() hands its URL and init over here, the Promise executor, through two
 * module variables: an executor that closed over them would be a closure and a
 * scope per request. They're read into locals first, before any user code (a
 * header getter) could call fetch() again. Open, headers and send run inside
 * the executor, so a throw from them rejects the promise, as the spec.
 */
let pendingUrl: any = null;
let pendingInit: any = null;

const startRequest = (resolve: (value: any) => void, reject: (reason: any) => void): void => {
  let url = pendingUrl;
  const init = pendingInit;
  pendingUrl = pendingInit = null;
  /*
   * cache: 'no-store' / 'no-cache' on a GET or HEAD, as whatwg-fetch: XHR can't
   * skip the HTTP cache, and TV browsers cache hard, so the URL gets a fresh
   * _=<time> (an existing _= is replaced). Done here, as sent, so Request.url
   * stays as given (the spec). An indexOf walk, no regex.
   */
  const cache = init.cache;
  if (cache === 'no-store' || cache === 'no-cache') {
    const upperMethod = init.method === undefined ? 'GET' : String(init.method).toUpperCase();
    if (upperMethod === 'GET' || upperMethod === 'HEAD') {
      const stamp = '_=' + new Date().getTime();
      let at = url.indexOf('?_=');
      if (at === -1) {
        at = url.indexOf('&_=');
      }
      if (at === -1) {
        url += (url.indexOf('?') === -1 ? '?' : '&') + stamp;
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
  // bind, not an arrow: an arrow here would give every request a scope, signal or not.
  xhr._onAbort = signal !== null ? xhr.abort.bind(xhr) : null;
  xhr.open(init.method || 'GET', url, true);
  // After open(): open() fires readystatechange (OPENED) that no one needs.
  xhr.onreadystatechange = onHeadersReceived;
  xhr.onload = xhr.onerror = xhr.onabort = onSettled;
  if (init.credentials === 'include') {
    xhr.withCredentials = true;
  }
  const headers = init.headers;
  if (headers instanceof Headers && (headers as any)._xhr === null) {
    // A constructed Headers: its map as is, names already checked and lower-cased.
    const map = (headers as any)._map;
    for (const name in map) {
      xhr.setRequestHeader(name, map[name]);
    }
  } else if (headers instanceof Headers || Array.isArray(headers)) {
    const headersObject: any = headers instanceof Headers ? headers : new (Headers as any)(headers);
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

/* The init for fetch(url): read, never written. */
const NO_INIT = {};

export const fetch = (input: any, options?: any): Promise<any> => {
  let init = options || NO_INIT;
  let url: string = input;
  /*
   * A Request: its fields, overridden by init. A bad init throws here, synchronously:
   * a promise rejected before the caller can attach a handler froze Chromium 41
   * (see json()).
   */
  if (input instanceof Request) {
    const request: any = options ? new (Request as any)(input, options) : input;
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
    // Rejects in a reaction, after the caller's handler is on (see json()). The handler captures
    // nothing, so fetch() itself needs no scope.
    return Promise.resolve(reason).then((error: any) => {
      throw error;
    });
  }
  /*
   * A GET or HEAD with a body rejects, as the spec, in a reaction (Chromium 41,
   * see json()). POST and PUT as written skip the check.
   */
  const method = init.method;
  if (init.body != null && method !== 'POST' && method !== 'PUT') {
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
