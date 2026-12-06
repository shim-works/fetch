import { Headers } from './headers.js';
import { EMPTY_BODY } from './empty-body.js';
import { XhrResponse } from './xhr-response.js';
import { createAnchor } from './create-anchor.js';

/* Resolves URLs for `redirected` and Response.redirect(). Made on first use. */
let anchor: any = null;

/* One native TextEncoder and TextDecoder, each made on first use. */
let encoder: any = null;
let decoder: any = null;

/*
 * Reads a Blob body through a FileReader. Only constructed responses hold a Blob.
 *
 * PERF: breaking syntax rules here: a module-level helper (spackle's island
 * rule says write code where it runs). Written inside text() / arrayBuffer(),
 * its closure made every call of them allocate a scope, blob or not: +4 MB
 * garbage (Chromium 41 churn, emulator, medians of 5, 2 Dec 2026).
 */
const loadBlob = (blob: Blob, shouldReadText: boolean): Promise<any> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    if (shouldReadText) {
      reader.readAsText(blob);
    } else {
      reader.readAsArrayBuffer(blob);
    }
  });

/*
 * new Response(body, init). The body goes into a holder shaped like an XHR
 * (responseType, responseText, response), so the readers below serve both
 * kinds of response unchanged. Bodies, as the spec says:
 *   - null: no body
 *   - a string: text/plain;charset=UTF-8 unless the headers give a type
 *   - an ArrayBuffer, or a view of one: copied
 *   - a Blob: typed from its type, read through a FileReader
 *   - URLSearchParams: application/x-www-form-urlencoded
 *   - FormData: kept as it is
 *   - anything else: String(body)
 */
export function Response(this: any, body?: any, init?: any) {
  const options = init || {};
  let status = 200;
  if (options.status !== undefined) {
    status = options.status | 0;
  }
  if (status < 200 || status > 599) {
    throw new RangeError('Response: status ' + options.status + ' is not 200-599');
  }
  const isNoBodyStatus = status === 204 || status === 205 || status === 304;
  if (body != null && isNoBodyStatus) {
    throw new TypeError('Response: status ' + status + ' cannot have a body');
  }
  let statusText = '';
  if (options.statusText !== undefined) {
    statusText = String(options.statusText);
  }
  for (let i = 0; i < statusText.length; i++) {
    const code = statusText.charCodeAt(i);
    const isLineBreak = code === 10 || code === 13;
    if (isLineBreak || code > 255) {
      throw new TypeError('Response: invalid statusText');
    }
  }
  const headers = new (Headers as any)(options.headers);
  let holder: any;
  if (body == null) {
    holder = EMPTY_BODY;
  } else if (body instanceof ArrayBuffer) {
    holder = { responseType: 'arraybuffer', responseText: '', response: body.slice(0), _isShared: false };
  } else if (body.buffer instanceof ArrayBuffer) {
    holder = {
      responseType: 'arraybuffer',
      responseText: '',
      response: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
      _isShared: false,
    };
  } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
    // Kept as it is, as whatwg-fetch: formData() hands it back, fetch() sends it (XHR writes the multipart).
    holder = { responseType: 'formdata', responseText: '', response: body, _isShared: false };
  } else if (body instanceof Blob) {
    holder = { responseType: 'blob', responseText: '', response: body, _isShared: false };
    if (body.type !== '' && !headers.has('content-type')) {
      headers.set('content-type', body.type);
    }
  } else {
    holder = { responseType: '', responseText: String(body), response: null, _isShared: false };
    if (!headers.has('content-type')) {
      const isParams = typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams;
      if (isParams) {
        headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
      } else {
        headers.set('content-type', 'text/plain;charset=UTF-8');
      }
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

/* url and headers, made when read (see XhrResponse). A constructed response has no URL. */
Object.defineProperty(responsePrototype, 'url', {
  configurable: true,
  get: function (this: any): string {
    if (this._requestUrl === null) {
      return '';
    }
    return this._source.responseURL || this._requestUrl;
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
 * type and redirected: getters on the prototype, so no field per response,
 * worked out only when read.
 *   type: 'default' for a constructed response, 'error' for Response.error()
 *     (the one constructed response with status 0), 'basic' for a fetched one
 *     from the same origin (or a data: URL), 'cors' otherwise.
 *   redirected: the final URL isn't the one asked for. Always false where the
 *     engine has no responseURL (Safari 7.1).
 */
Object.defineProperty(responsePrototype, 'type', {
  configurable: true,
  get: function (this: any): string {
    if (this._requestUrl === null) {
      return this.status === 0 ? 'error' : 'default';
    }
    const location = self.location;
    const isSameOrigin = this.url.indexOf(location.protocol + '//' + location.host + '/') === 0;
    const isData = this.url.indexOf('data:') === 0;
    if (isSameOrigin || isData) {
      return 'basic';
    }
    return 'cors';
  },
});
Object.defineProperty(responsePrototype, 'redirected', {
  configurable: true,
  get: function (this: any): boolean {
    if (this._requestUrl === null) {
      return false;
    }
    const finalUrl = this._source.responseURL;
    if (!finalUrl) {
      return false;
    }
    if (anchor === null) {
      anchor = createAnchor();
    }
    anchor.href = this._requestUrl;
    let askedUrl: string = anchor.href;
    const hash = askedUrl.indexOf('#');
    if (hash !== -1) {
      askedUrl = askedUrl.slice(0, hash);
    }
    return askedUrl !== finalUrl;
  },
});

/*
 * Every reader starts the same way: a body can be read once (bodyUsed, then a
 * TypeError), except the shared empty body, which is never used up. The
 * rejection happens in a reaction, after the caller's handler is attached
 * (see json() for why).
 */
responsePrototype.text = function (): Promise<string> {
  const source: any = this._source;
  // Aborted after the response arrived: the body rejects with the reason, as native fetch (whatwg-fetch reads it anyway).
  const signal = source._signal;
  if (signal && signal.aborted) {
    return Promise.resolve(signal.reason).then((reason: any) => {
      if (reason === undefined) {
        reason = new Error('Aborted');
        reason.name = 'AbortError';
      }
      throw reason;
    });
  }
  if (source !== EMPTY_BODY) {
    if (this.bodyUsed) {
      return Promise.resolve().then(() => {
        throw new TypeError('Body already read');
      });
    }
    this.bodyUsed = true;
  }
  // Read once: on an XHR, every property read is a call into the engine.
  const responseType = source.responseType;
  if (responseType === '') {
    return Promise.resolve(source.responseText);
  }
  if (responseType === 'blob') {
    return loadBlob(source.response, true);
  }
  if (responseType === 'formdata') {
    return Promise.resolve(new TypeError('Body: a FormData body reads only as formData()')).then((error: any) => {
      throw error;
    });
  }
  const bytes = new Uint8Array(source.response);
  const NativeTextDecoder = (self as any).TextDecoder;
  if (NativeTextDecoder) {
    if (decoder === null) {
      decoder = new NativeTextDecoder();
    }
    return Promise.resolve(decoder.decode(bytes));
  }
  /*
   * No TextDecoder (Safari 7.1-10.0): the WHATWG UTF-8 decoder, written out,
   * in the same replacement mode as TextDecoder. A bad byte sequence becomes
   * one U+FFFD and the byte that broke it is looked at again. Code units are
   * turned into a string 8 K at a time, under every engine's argument limit.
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
      needed = 0;
      seen = 0;
      codePoint = 0;
      lower = 0x80;
      upper = 0xbf;
      units.push(0xfffd);
      i--;
    } else {
      lower = 0x80;
      upper = 0xbf;
      codePoint = (codePoint << 6) | (byte & 0x3f);
      seen++;
      if (seen === needed) {
        if (codePoint > 0xffff) {
          codePoint -= 0x10000;
          units.push(0xd800 + (codePoint >> 10), 0xdc00 + (codePoint & 0x3ff));
        } else {
          units.push(codePoint);
        }
        needed = 0;
        seen = 0;
        codePoint = 0;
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
  if (units.length > 0) {
    decoded += String.fromCharCode.apply(null, units);
  }
  return Promise.resolve(decoded);
};

/*
 * Parse in a reaction, so a bad body rejects a promise that already has the
 * caller's handler. On Chromium 41 (emulator, Electron 0.24) a promise that
 * rejects before any handler is attached froze the page: both
 * `new Promise(r => r(JSON.parse(t)))` and `try/catch + Promise.reject(e)` hung
 * the behaviour checks there. Two promises, no closure, no try/catch.
 */
responsePrototype.json = function (): Promise<any> {
  return this.text().then(JSON.parse);
};

/*
 * The bytes as received when the XHR read them as bytes; otherwise the UTF-8
 * encoding of the text. A response that was never cloned hands out the XHR's
 * own buffer, no copy (the common case: one licence, one read). Once clone()
 * has shared the XHR, every read gets its own copy, so one reader changing or
 * transferring its buffer can't reach into another's.
 */
responsePrototype.arrayBuffer = function (): Promise<ArrayBuffer> {
  const source: any = this._source;
  // Aborted after the response arrived: as text().
  const signal = source._signal;
  if (signal && signal.aborted) {
    return Promise.resolve(signal.reason).then((reason: any) => {
      if (reason === undefined) {
        reason = new Error('Aborted');
        reason.name = 'AbortError';
      }
      throw reason;
    });
  }
  if (source !== EMPTY_BODY) {
    if (this.bodyUsed) {
      return Promise.resolve().then(() => {
        throw new TypeError('Body already read');
      });
    }
    this.bodyUsed = true;
  }
  const responseType = source.responseType;
  if (responseType === 'arraybuffer') {
    if (source._isShared) {
      return Promise.resolve(source.response.slice(0));
    }
    return Promise.resolve(source.response);
  }
  if (responseType === 'blob') {
    return loadBlob(source.response, false);
  }
  if (responseType === 'formdata') {
    return Promise.resolve(new TypeError('Body: a FormData body reads only as formData()')).then((error: any) => {
      throw error;
    });
  }
  const text: string = source.responseText;
  const NativeTextEncoder = (self as any).TextEncoder;
  if (NativeTextEncoder) {
    if (encoder === null) {
      encoder = new NativeTextEncoder();
    }
    return Promise.resolve(encoder.encode(text).buffer as ArrayBuffer);
  }
  /*
   * No TextEncoder (Safari 7.1-10.0): WHATWG UTF-8 encoding, written out. A
   * lone surrogate (half of a pair) becomes U+FFFD (EF BF BD). The output is
   * sized first, then filled.
   */
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      size += 1;
    } else if (code < 0x800) {
      size += 2;
    } else {
      const isPairStart = code >= 0xd800 && code <= 0xdbff;
      const isPair = isPairStart && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
      if (isPair) {
        size += 4;
        i++;
      } else {
        size += 3;
      }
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
      const isPairStart = code >= 0xd800 && code <= 0xdbff;
      const isPair = isPairStart && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
      if (isPair) {
        code = 0x10000 + ((code - 0xd800) << 10) + (text.charCodeAt(++i) - 0xdc00);
        out[at++] = 0xf0 | (code >> 18);
        out[at++] = 0x80 | ((code >> 12) & 0x3f);
      } else {
        const isLoneSurrogate = code >= 0xd800 && code <= 0xdfff;
        if (isLoneSurrogate) {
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

/* Typed from Content-Type, as the spec's blob(). Built from the bytes, the text or the Blob, whichever is held. */
responsePrototype.blob = function (): Promise<Blob> {
  const source: any = this._source;
  // Aborted after the response arrived: as text().
  const signal = source._signal;
  if (signal && signal.aborted) {
    return Promise.resolve(signal.reason).then((reason: any) => {
      if (reason === undefined) {
        reason = new Error('Aborted');
        reason.name = 'AbortError';
      }
      throw reason;
    });
  }
  if (source !== EMPTY_BODY) {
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
  let content = source.response;
  if (source.responseType === '') {
    content = source.responseText;
  }
  return Promise.resolve(new Blob([content], { type: type }));
};

/*
 * application/x-www-form-urlencoded bodies, as whatwg-fetch: '+' is a space,
 * names and values are percent-decoded (a bad escape rejects, in the reaction).
 * Not yet: multipart/form-data bodies.
 */
responsePrototype.formData = function (): Promise<FormData> {
  const source: any = this._source;
  // Aborted after the response arrived: as text().
  const signal = source._signal;
  if (signal && signal.aborted) {
    return Promise.resolve(signal.reason).then((reason: any) => {
      if (reason === undefined) {
        reason = new Error('Aborted');
        reason.name = 'AbortError';
      }
      throw reason;
    });
  }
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
      if (equals === -1) {
        form.append(decodeURIComponent(pair), '');
      } else {
        form.append(decodeURIComponent(pair.slice(0, equals)), decodeURIComponent(pair.slice(equals + 1)));
      }
    }
    return form;
  });
};

/* The body can be read again underneath, so a clone just shares it. */
responsePrototype.clone = function (): any {
  if (this.bodyUsed) {
    throw new TypeError('Response: body already read');
  }
  const source: any = this._source;
  if (source !== EMPTY_BODY) {
    source._isShared = true;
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

/* Response.error(): status 0 (so type is 'error'), no headers, and they can't be changed. */
(Response as any).error = (): any => {
  const errorResponse = new (Response as any)();
  errorResponse.ok = false;
  errorResponse.status = 0;
  errorResponse.headers._xhr = { getResponseHeader: () => null, getAllResponseHeaders: () => '' };
  return errorResponse;
};

/* Response.redirect(url, status = 302): Location is the URL resolved against the page. */
(Response as any).redirect = (url: string, status?: number): any => {
  let redirectStatus = 302;
  if (status !== undefined) {
    redirectStatus = status;
  }
  const isRedirectStatus = [301, 302, 303, 307, 308].indexOf(redirectStatus) !== -1;
  if (!isRedirectStatus) {
    throw new RangeError('Response.redirect: status ' + redirectStatus + ' is not a redirect');
  }
  if (anchor === null) {
    anchor = createAnchor();
  }
  anchor.href = String(url);
  return new (Response as any)(null, { status: redirectStatus, headers: { location: anchor.href } });
};
