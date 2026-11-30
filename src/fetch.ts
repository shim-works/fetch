/**
 * Spec: https://fetch.spec.whatwg.org/ — but the surface is unfetch's (v5), on
 * purpose: `fetch(url, { method, headers, body, credentials })` resolving to a
 * response with ok / status / statusText / url / headers and text() / json() /
 * blob() / clone(), plus the spec's arrayBuffer(). No Request / Response /
 * Headers globals.
 *
 * Built for old engines (Chrome 38, Safari 7.1) where every allocation is
 * collector work. Per request: one Promise, one XHR, one handler closure, one
 * response object, one headers object. Everything else lives on prototypes.
 *
 * Body format is chosen from Content-Type when the headers arrive, the last
 * moment XHR allows it (responseType throws once loading starts): text, JSON,
 * XML and friends stay text, so text() and json() read responseText with no
 * extra copy; anything else is read as an ArrayBuffer, so arrayBuffer() and
 * blob() get the exact bytes. A reader that asks for the other form converts.
 */

/** Read the native off window: the bare name resolves to this module's own export. */
export const isSupported = (): boolean => typeof (window as any).fetch === 'function';

/*
 * UTF-8 both ways, only for a reader that asks for the other form of the body.
 * The readers inline native TextEncoder/TextDecoder (Chrome 38+, Safari 10.1+),
 * one instance each, made on first use. The JS codecs below are the fallback for
 * Safari 7.1-10.0 and behave identically (checked against the natives in
 * tests/body.test.ts).
 *
 * Not inlined, the one exception to the island's inline rule (spackle's
 * decodeLenient is the precedent): ~50 lines each, reached only on an engine
 * without the native codec AND a reader that mismatches the body.
 */
let encoder: any = null;
let decoder: any = null;

/** WHATWG UTF-8 encode: lone surrogates become U+FFFD (EF BF BD), as TextEncoder. */
export const encodeUtf8Js = (str: string): Uint8Array => {
  let size = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) size += 1;
    else if (c < 0x800) size += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length && (str.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      size += 4;
      i++;
    } else size += 3;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      out[at++] = c;
    } else if (c < 0x800) {
      out[at++] = 0xc0 | (c >> 6);
      out[at++] = 0x80 | (c & 0x3f);
    } else {
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length && (str.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
        c = 0x10000 + ((c - 0xd800) << 10) + (str.charCodeAt(++i) - 0xdc00);
        out[at++] = 0xf0 | (c >> 18);
        out[at++] = 0x80 | ((c >> 12) & 0x3f);
      } else {
        if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
        out[at++] = 0xe0 | (c >> 12);
      }
      out[at++] = 0x80 | ((c >> 6) & 0x3f);
      out[at++] = 0x80 | (c & 0x3f);
    }
  }
  return out;
};

/*
 * The WHATWG UTF-8 decoder (replacement mode, as TextDecoder): a bad sequence
 * becomes one U+FFFD and the offending byte is looked at again. Code units are
 * collected and flushed through String.fromCharCode in 8 K chunks, under any
 * engine's argument limit.
 */
export const decodeUtf8Js = (bytes: Uint8Array): string => {
  let out = '';
  const units: number[] = [];
  let needed = 0;
  let seen = 0;
  let cp = 0;
  let lower = 0x80;
  let upper = 0xbf;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (needed === 0) {
      if (b <= 0x7f) units.push(b);
      else if (b >= 0xc2 && b <= 0xdf) {
        needed = 1;
        cp = b & 0x1f;
      } else if (b >= 0xe0 && b <= 0xef) {
        if (b === 0xe0) lower = 0xa0;
        if (b === 0xed) upper = 0x9f;
        needed = 2;
        cp = b & 0xf;
      } else if (b >= 0xf0 && b <= 0xf4) {
        if (b === 0xf0) lower = 0x90;
        if (b === 0xf4) upper = 0x8f;
        needed = 3;
        cp = b & 0x7;
      } else units.push(0xfffd);
    } else if (b < lower || b > upper) {
      needed = seen = cp = 0;
      lower = 0x80;
      upper = 0xbf;
      units.push(0xfffd);
      i--;
    } else {
      lower = 0x80;
      upper = 0xbf;
      cp = (cp << 6) | (b & 0x3f);
      if (++seen === needed) {
        if (cp > 0xffff) {
          cp -= 0x10000;
          units.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        } else units.push(cp);
        needed = seen = cp = 0;
      }
    }
    if (units.length >= 8192) {
      out += String.fromCharCode.apply(null, units);
      units.length = 0;
    }
  }
  if (needed !== 0) units.push(0xfffd);
  return units.length ? out + String.fromCharCode.apply(null, units) : out;
};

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
  const xhr: any = this._x;
  if (xhr.responseType !== 'arraybuffer') return Promise.resolve(xhr.responseText);
  // inlined: UTF-8 decode, native where there is one
  const TD = (window as any).TextDecoder;
  return Promise.resolve(TD ? (decoder || (decoder = new TD())).decode(new Uint8Array(xhr.response)) : decodeUtf8Js(new Uint8Array(xhr.response)));
};

/*
 * Parse in a reaction, so a bad body rejects a promise that already has the
 * caller's handler. On Chromium 41 (emulator, Electron 0.24) a promise that
 * rejects before any handler is attached froze the renderer: both
 * `new Promise(r => r(JSON.parse(t)))` and `try/catch + Promise.reject(e)` hung
 * bench/verify.js there. Two promises, no closure, no try/catch.
 */
R.json = function (): Promise<any> {
  const xhr: any = this._x;
  if (xhr.responseType !== 'arraybuffer') return Promise.resolve(xhr.responseText).then(JSON.parse);
  // inlined: UTF-8 decode, as text()
  const TD = (window as any).TextDecoder;
  return Promise.resolve(TD ? (decoder || (decoder = new TD())).decode(new Uint8Array(xhr.response)) : decodeUtf8Js(new Uint8Array(xhr.response))).then(JSON.parse);
};

/*
 * Bytes as received when the XHR read them as bytes; the UTF-8 encoding of the
 * text otherwise. A response with no clones hands out the XHR's own buffer, no
 * copy (the common case: one license, one read). Once clone() has shared the
 * XHR, every read gets its own copy, so one reader mutating or transferring its
 * buffer can't reach into another's.
 */
R.arrayBuffer = function (): Promise<ArrayBuffer> {
  const xhr: any = this._x;
  if (xhr.responseType === 'arraybuffer') return Promise.resolve(xhr._shared ? xhr.response.slice(0) : xhr.response);
  // inlined: UTF-8 encode, native where there is one
  const TE = (window as any).TextEncoder;
  return Promise.resolve((TE ? (encoder || (encoder = new TE())).encode(xhr.responseText) : encodeUtf8Js(xhr.responseText)).buffer as ArrayBuffer);
};

/* Typed from Content-Type, as the spec's blob(). Bytes or text, as held. */
R.blob = function (): Promise<Blob> {
  const xhr = this._x;
  const type = xhr.getResponseHeader('content-type') || '';
  return Promise.resolve(new Blob([xhr.responseType === 'arraybuffer' ? xhr.response : xhr.responseText], { type: type }));
};

/* The body lives on the XHR and is re-readable, so a clone just shares the XHR. */
R.clone = function (): any {
  (this._x as any)._shared = true;
  const copy = new (Response as any)(this._x, this._u);
  copy.headers._k = this.headers._k;
  return copy;
};

/**
 * One handler for every event, so a request costs one closure, not five.
 *
 * readystatechange only matters once: at HEADERS_RECEIVED it picks the body
 * format from Content-Type, then drops itself, so a large body's LOADING
 * events (13 on a 500 KB body in Chromium 41) never reach JS.
 *
 * Settling drops every handler first: a settled request keeps nothing alive
 * through the XHR. unfetch never settles on timeout or abort; this rejects, so
 * nothing hangs.
 */
export const fetch = (url: string, options?: any): Promise<any> => {
  const init = options || {};
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onreadystatechange = xhr.onload = xhr.onerror = xhr.ontimeout = xhr.onabort = function (e: Event): void {
      const type = e.type;
      if (type === 'readystatechange') {
        if (xhr.readyState !== 2) return;
        xhr.onreadystatechange = null;
        // inlined: text-like Content-Type (text/*, JSON, XML, JavaScript, form
        // data) or none at all stays text; anything else (octet-stream, images,
        // protobuf, DRM licences) is bytes.
        const type = xhr.getResponseHeader('content-type');
        if (type !== null) {
          const t = type.toLowerCase();
          if (
            t.indexOf('text/') !== 0 &&
            t.indexOf('json') === -1 &&
            t.indexOf('xml') === -1 &&
            t.indexOf('javascript') === -1 &&
            t.indexOf('x-www-form-urlencoded') === -1
          ) {
            xhr.responseType = 'arraybuffer';
          }
        }
        return;
      }
      xhr.onreadystatechange = xhr.onload = xhr.onerror = xhr.ontimeout = xhr.onabort = null;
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
