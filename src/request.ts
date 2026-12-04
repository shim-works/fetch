import { Headers } from './headers.js';
import { Response } from './response.js';
import { EMPTY_BODY } from './empty-body.js';
import { createAnchor } from './create-anchor.js';

/* Resolves a relative URL against the page, as the spec's Request does. Made on first use. */
let anchor: any = null;

/*
 * Request(input, init): url, method, headers, credentials, mode, cache,
 * referrer, signal, the body readers and bodyUsed. No redirect or integrity.
 * Methods the spec normalises are upper-cased; any other is kept as given.
 *
 * A body goes through the Response constructor, the one place bodies are read
 * in and typed: the holder and Content-Type come back from it. The raw body
 * stays on _body for fetch() to send as given. This runs only when you build a
 * Request yourself: fetch(url, init) makes none.
 */
export function Request(this: any, input: any, init?: any) {
  const options = init || {};
  let source: any = null;
  if (input instanceof Request) {
    source = input;
  }
  const hasSource = source !== null;

  let url: string;
  if (hasSource) {
    url = source.url;
  } else {
    if (anchor === null) {
      anchor = createAnchor();
    }
    anchor.href = String(input);
    url = anchor.href;
  }

  let method = 'GET';
  if (options.method !== undefined) {
    method = String(options.method);
  } else if (hasSource) {
    method = source.method;
  }
  const upperMethod = method.toUpperCase();
  const isStandardMethod = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'].indexOf(upperMethod) !== -1;
  if (isStandardMethod) {
    method = upperMethod;
  }

  let body = null;
  if (options.body !== undefined) {
    body = options.body;
  } else if (hasSource) {
    body = source._body;
  }
  const isGetOrHead = method === 'GET' || method === 'HEAD';
  if (body != null && isGetOrHead) {
    throw new TypeError('Request: ' + method + ' cannot have a body');
  }

  let headersInit;
  if (options.headers !== undefined) {
    headersInit = options.headers;
  } else if (hasSource) {
    headersInit = source.headers;
  }
  let headers = new (Headers as any)(headersInit);
  let holder: any = EMPTY_BODY;
  if (body != null) {
    const typed = new (Response as any)(body, { headers: headers });
    headers = typed.headers;
    holder = typed._source;
  }

  let credentials = hasSource ? source.credentials : 'same-origin';
  if (options.credentials) {
    credentials = options.credentials;
  }
  let mode = hasSource ? source.mode : 'cors';
  if (options.mode) {
    mode = options.mode;
  }
  let cache = hasSource ? source.cache : 'default';
  if (options.cache) {
    cache = options.cache;
  }

  // referrer, as the spec: '' and 'about:client' as given; a URL is resolved, and kept only when same-origin.
  let referrer = hasSource ? source.referrer : 'about:client';
  if (options.referrer !== undefined) {
    referrer = String(options.referrer);
    if (referrer !== '' && referrer !== 'about:client') {
      if (anchor === null) {
        anchor = createAnchor();
      }
      anchor.href = referrer;
      const origin = self.location.protocol + '//' + self.location.host + '/';
      const isSameOrigin = anchor.href.indexOf(origin) === 0;
      referrer = isSameOrigin ? anchor.href : 'about:client';
    }
  }

  // The given signal (null drops the source Request's), else the source Request's, else a fresh one where the engine can make it.
  let signal = null;
  if (options.signal !== undefined) {
    signal = options.signal;
  } else if (hasSource) {
    signal = source.signal;
  }
  if (!signal) {
    const NativeAbortController = (self as any).AbortController;
    signal = NativeAbortController ? new NativeAbortController().signal : undefined;
  }

  this.url = url;
  this.method = method;
  this.headers = headers;
  this.credentials = credentials;
  this.mode = mode;
  this.cache = cache;
  this.referrer = referrer;
  this.signal = signal;
  this._body = body;
  this._source = holder;
  this.bodyUsed = false;
}

const requestPrototype: any = Request.prototype;

requestPrototype.clone = function (): any {
  if (this.bodyUsed) {
    throw new TypeError('Request: body already read');
  }
  return new (Request as any)(this);
};

/* A Request reads its body exactly as a Response does: the same functions. */
const responsePrototype: any = Response.prototype;
requestPrototype.text = responsePrototype.text;
requestPrototype.json = responsePrototype.json;
requestPrototype.arrayBuffer = responsePrototype.arrayBuffer;
requestPrototype.blob = responsePrototype.blob;
requestPrototype.formData = responsePrototype.formData;
