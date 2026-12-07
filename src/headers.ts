/*
 * Headers, as the Fetch spec (https://fetch.spec.whatwg.org/#headers-class).
 *
 * One class with two ways of storing headers. Both kinds set the same fields
 * in the same order, so old V8 sees one object shape (a "hidden class") and
 * keeps its fast paths. A response sets _xhr after construction.
 *   - A response's headers point at its XHR (_xhr). get() and has() ask the XHR
 *     directly: getResponseHeader ignores case and joins repeated names with
 *     ', ' for us. keys() reads the raw header block once, on first call.
 *     These headers can't be changed, as the spec's "response" guard says.
 *   - A Headers you construct keeps its own map (_map): lower-case names,
 *     repeated values joined with ', '. The map is made on the first write.
 */

/* The characters a header name may use besides letters and digits (an HTTP "token"). */
const TOKEN_SYMBOLS = "!#$%&'*+-.^_`|~";

/*
 * The response headers a page may always read (the CORS safelist). Any other
 * name is looked up in getAllResponseHeaders() first: asking getResponseHeader
 * for a header a cross-origin server didn't expose logs "Refused to get unsafe
 * header" in Chrome, though it returns null either way. Seen on an app reading
 * Retry-After, LG webOS 3.5 (Chrome 38) and Chromium 44, 2026-12-07.
 */
const SAFELISTED = ',cache-control,content-language,content-length,content-type,expires,last-modified,pragma,';

export function Headers(this: any, init?: any) {
  this._xhr = null;
  this._keys = null;
  this._map = null;
  if (init === undefined) {
    return;
  }
  const isObject = typeof init === 'object' || typeof init === 'function';
  if (init === null || !isObject) {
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
 * The one place a name is checked: it must be a token, as the spec says, or
 * it's a TypeError. A character-by-character walk, no regex. has(), append(),
 * set() and delete() check by calling get(). A response's headers skip the
 * check: getResponseHeader takes any name, and that's the path every fetch uses.
 */
headersPrototype.get = function (name: string): string | null {
  if (this._xhr !== null) {
    const lower = String(name).toLowerCase();
    const isSafelisted = SAFELISTED.indexOf(',' + lower + ',') !== -1;
    if (!isSafelisted && this._names().indexOf(lower) === -1) {
      return null;
    }
    return this._xhr.getResponseHeader(name);
  }
  const key = String(name).toLowerCase();
  if (key === '') {
    throw new TypeError('Headers: empty name');
  }
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    const isLetter = code >= 97 && code <= 122;
    const isDigit = code >= 48 && code <= 57;
    const isTokenChar = isLetter || isDigit || TOKEN_SYMBOLS.indexOf(key.charAt(i)) !== -1;
    if (!isTokenChar) {
      throw new TypeError('Headers: invalid name ' + name);
    }
  }
  const map = this._map;
  if (map !== null && key in map) {
    return map[key];
  }
  return null;
};

headersPrototype.has = function (name: string): boolean {
  return this.get(name) !== null;
};

/* The one write path. A value is a byte string with no NUL, CR or LF, as the spec says. */
headersPrototype.append = function (name: string, value: string): void {
  if (this._xhr !== null) {
    throw new TypeError('Headers: immutable');
  }
  const previous = this.get(name);
  const text = String(value);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isLineBreakOrNul = code === 0 || code === 10 || code === 13;
    if (isLineBreakOrNul || code > 255) {
      throw new TypeError('Headers: invalid value for ' + name);
    }
  }
  if (this._map === null) {
    this._map = Object.create(null);
  }
  this._map[String(name).toLowerCase()] = previous === null ? text : previous + ', ' + text;
};

/* append() checks the name and value before anything changes; then the value replaces the old one. */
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
 * The header names, lower-case, each once: what keys(), values(), entries() and
 * forEach() walk. A constructed Headers sorts them, as the spec says.
 *
 * A response's names come in the order the server sent them, found by walking
 * the raw header block with indexOf, then cached. (unfetch lower-cases the
 * whole block and runs a regex with a callback per line.) Lines end in CRLF
 * per the XHR spec; a bare LF works too, since the CR sits after the value.
 */
headersPrototype._names = function (): string[] {
  if (this._xhr === null) {
    if (this._map === null) {
      return [];
    }
    return Object.keys(this._map).sort();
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
    const hasName = colon !== -1 && colon < end && colon > start;
    if (hasName) {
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
 * keys(), values() and entries() return plain arrays, as unfetch does, that
 * can also be stepped like whatwg-fetch's iterators: `headers.entries().next()`
 * works, and so do for-of, spread and indexing.
 *
 * next() lives on one shared prototype (a child of Array.prototype) that each
 * returned array is switched to. The cursor (_at) is added on the first
 * next(), hidden from for-in, so an array that's only indexed never gets one.
 * Every call returns a fresh array, so two walks never share a cursor.
 *
 * PERF: breaking syntax rules here: `__proto__` instead of copying next() onto
 * each array with Object.defineProperties, which builds a descriptor object
 * per call on old V8. Measured: setting next() up per call instead was +4 MB
 * garbage (Chromium 41 churn, emulator, medians of 5, 2 Dec 2026).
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

/* A constructed Headers' names are already a fresh array; a response's cached list is copied. */
headersPrototype.keys = function (): string[] {
  const names: string[] = this._names();
  let out: any = names;
  if (this._xhr !== null) {
    out = names.slice();
  }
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
