/**
 * Spec: https://fetch.spec.whatwg.org/ — but the surface is unfetch's (v5), on
 * purpose: `fetch(url, { method, headers, body, credentials })` resolving to a
 * response with ok / status / statusText / url / headers and text() / json() /
 * blob() / clone(). No Request / Response / Headers globals.
 *
 * Built for old engines (Chrome 38, Safari 7.1) where every allocation is
 * collector work. Per request: one Promise, one XHR, one handler closure, one
 * response object, one headers object. Everything else lives on prototypes.
 *
 * Bodies stay text (responseType ''): text() and json() read responseText with
 * no extra copy, which is the whole of unfetch's surface.
 */

/** Read the native off window: the bare name resolves to this module's own export. */
export const isSupported = (): boolean => typeof (window as any).fetch === 'function';

/**
 * Response headers over the XHR. get/has go straight to getResponseHeader, which
 * is case-insensitive and joins repeated names with ', ' natively. keys() parses
 * the raw block once, on first call, and keeps the list.
 */
function ResponseHeaders(this: any, xhr: XMLHttpRequest) {
  this._x = xhr;
  this._k = null;
}

const H: any = ResponseHeaders.prototype;

H.get = function (name: string): string | null {
  return this._x.getResponseHeader(name);
};

H.has = function (name: string): boolean {
  return this._x.getResponseHeader(name) !== null;
};

/*
 * Lower-cased names, first-seen order, each once. An indexOf walk over the raw
 * block instead of unfetch's toLowerCase-the-whole-block + regex replace with a
 * callback per line: only the names are sliced and lower-cased. Lines end in
 * CRLF per the XHR spec; a bare LF is handled too (the CR is never part of a
 * name, it sits after the value).
 */
H.keys = function (): string[] {
  if (this._k !== null) return this._k;
  const raw: string = this._x.getAllResponseHeaders() || '';
  const keys: string[] = [];
  let start = 0;
  while (start < raw.length) {
    let end = raw.indexOf('\n', start);
    if (end === -1) end = raw.length;
    const colon = raw.indexOf(':', start);
    if (colon !== -1 && colon < end && colon > start) {
      const name = raw.slice(start, colon).toLowerCase();
      if (keys.indexOf(name) === -1) keys.push(name);
    }
    start = end + 1;
  }
  this._k = keys;
  return keys;
};

H.entries = function (): Array<[string, string]> {
  const keys: string[] = this.keys();
  const out: Array<[string, string]> = [];
  for (let i = 0; i < keys.length; i++) out.push([keys[i], this._x.getResponseHeader(keys[i])]);
  return out;
};

/**
 * Plain data props for what unfetch exposes as data; methods on the prototype,
 * where unfetch builds 7 closures and 2 objects per response (and again per clone()).
 * `url` falls back to the requested URL, as passed, where the engine has no
 * responseURL (Safari 7.1); unfetch reports undefined there.
 */
function Response(this: any, xhr: XMLHttpRequest, url: string) {
  const status = xhr.status;
  this._x = xhr;
  this._u = url;
  this.ok = status >= 200 && status < 300;
  this.status = status;
  this.statusText = xhr.statusText;
  this.url = xhr.responseURL || url;
  this.headers = new (ResponseHeaders as any)(xhr);
}

const R: any = Response.prototype;

R.text = function (): Promise<string> {
  return Promise.resolve(this._x.responseText);
};

/*
 * Parse in a reaction, so a bad body rejects a promise that already has the
 * caller's handler. On Chromium 41 (emulator, Electron 0.24) a promise that
 * rejects before any handler is attached froze the renderer: both
 * `new Promise(r => r(JSON.parse(t)))` and `try/catch + Promise.reject(e)` hung
 * bench/verify.js there. Two promises, no closure, no try/catch.
 */
R.json = function (): Promise<any> {
  return Promise.resolve(this._x.responseText).then(JSON.parse);
};

// unfetch's blob(): built from the text body. Binary bodies are out of scope.
R.blob = function (): Promise<Blob> {
  return Promise.resolve(new Blob([this._x.responseText]));
};

/* The body is the XHR's responseText: re-readable, so a clone just shares the XHR. */
R.clone = function (): any {
  const copy = new (Response as any)(this._x, this._u);
  copy.headers._k = this.headers._k;
  return copy;
};

/**
 * One handler for all four outcomes, so a request costs one closure, not four.
 * It drops all four first: a settled request keeps nothing alive through the XHR.
 * unfetch never settles on timeout or abort; this rejects, so nothing hangs.
 */
export const fetch = (url: string, options?: any): Promise<any> => {
  const init = options || {};
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onload = xhr.onerror = xhr.ontimeout = xhr.onabort = function (e: Event): void {
      xhr.onload = xhr.onerror = xhr.ontimeout = xhr.onabort = null;
      const type = e.type;
      if (type === 'load') resolve(new (Response as any)(xhr, url));
      else if (type === 'error') reject(new TypeError('Network request failed'));
      else if (type === 'timeout') reject(new TypeError('Network request timed out'));
      else reject(new TypeError('Network request aborted'));
    };
    xhr.open(init.method || 'GET', url, true);
    xhr.withCredentials = init.credentials === 'include';
    const headers = init.headers;
    // unfetch's loop: own and inherited enumerable names, as given.
    for (const name in headers) xhr.setRequestHeader(name, headers[name]);
    xhr.send(init.body == null ? null : init.body);
  });
};
