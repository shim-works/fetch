/**
 * The fetch island against native fetch, side by side on the same fixture
 * endpoint (spackle's polyfill-vs-native style). Fixture routes:
 * fixtures/endpoints.mjs, served by the vitest dev server.
 */
import { fetch as polyfill, Headers as PolyHeaders, Request as PolyRequest, Response as PolyResponse } from '../src/ponyfill.js';

/** Capture the XHR the polyfill makes, from inside send(). */
const captureXhr = (): { xhr: any; restore: () => void } => {
  const proto: any = XMLHttpRequest.prototype;
  const send = proto.send;
  const box: any = { xhr: null };
  proto.send = function (this: any, body: any) {
    box.xhr = this;
    return send.call(this, body);
  };
  box.restore = () => {
    proto.send = send;
  };
  return box;
};

const toArray = (it: any): any[] => (Array.isArray(it) ? it : Array.from(it));

/*
 * A stand-in XMLHttpRequest that loads with the given status and body, and
 * records the URL it was opened with: real XHRs can't load file:// here.
 */
const withFakeXhr = async (status: number, body: string, run: (opened: string[]) => Promise<void>): Promise<void> => {
  const opened: string[] = [];
  function FakeXhr(this: any) {
    this.readyState = 0;
    this.status = 0;
    this.statusText = '';
    this.responseURL = '';
    this.responseText = '';
    this.response = '';
    this.responseType = '';
  }
  FakeXhr.prototype.open = function (_method: string, url: string) {
    opened.push(url);
    this.readyState = 1;
  };
  FakeXhr.prototype.setRequestHeader = () => {};
  FakeXhr.prototype.getResponseHeader = () => null;
  FakeXhr.prototype.getAllResponseHeaders = () => '';
  FakeXhr.prototype.abort = () => {};
  FakeXhr.prototype.send = function (this: any) {
    setTimeout(() => {
      this.readyState = 4;
      this.status = status;
      this.responseText = this.response = body;
      this.onload({ type: 'load' });
    });
  };
  const w: any = window;
  const real = w.XMLHttpRequest;
  w.XMLHttpRequest = FakeXhr;
  try {
    await run(opened);
  } finally {
    w.XMLHttpRequest = real;
  }
};

describe('fetch — polyfill vs native', () => {
  it('json: small body matches native', async () => {
    const ours = await (await polyfill('/fx/json-small')).json();
    const native = await (await fetch('/fx/json-small')).json();
    expect(ours).toEqual(native);
  });

  it('text: matches native', async () => {
    const ours = await (await polyfill('/fx/text')).text();
    expect(ours).toBe(await (await fetch('/fx/text')).text());
    expect(ours).toBe('hello fetch');
  });

  it('status: 404 resolves, ok false', async () => {
    const r = await polyfill('/fx/status/404');
    const n = await fetch('/fx/status/404');
    expect(r.status).toBe(404);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(n.status);
    expect(r.ok).toBe(n.ok);
    expect(await r.text()).toBe('missing');
  });

  it('status: 200 ok true, statusText matches native', async () => {
    const r = await polyfill('/fx/text');
    const n = await fetch('/fx/text');
    expect(r.ok).toBe(true);
    expect(r.status).toBe(200);
    expect(r.statusText).toBe(n.statusText);
  });

  it('post: method, headers and body reach the server', async () => {
    const r = await polyfill('/fx/echo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Token': 'abc' },
      body: '{"a":1}',
    });
    const echo = await r.json();
    expect(echo.method).toBe('POST');
    expect(echo.headers['x-token']).toBe('abc');
    expect(echo.headers['content-type']).toBe('application/json');
    expect(echo.body).toBe('{"a":1}');
  });

  it('post: no body sends nothing', async () => {
    const echo = await (await polyfill('/fx/echo')).json();
    expect(echo.method).toBe('GET');
    expect(echo.body).toBe('');
  });

  it('headers: get/has case-insensitive', async () => {
    const r = await polyfill('/fx/text');
    const n = await fetch('/fx/text');
    expect(r.headers.get('Content-Type')).toBe(n.headers.get('Content-Type'));
    expect(r.headers.has('X-REQUEST-ID')).toBe(true);
    expect(r.headers.get('nope')).toBe(null);
    expect(r.headers.has('nope')).toBe(false);
  });

  it('headers: repeated name', async () => {
    const r = await polyfill('/fx/headers');
    const n = await fetch('/fx/headers');
    expect(r.headers.get('x-multi')).toBe(n.headers.get('x-multi'));
    expect(r.headers.get('x-multi')).toBe('a, b');
    expect(r.headers.keys().filter((k: string) => k === 'x-multi').length).toBe(1);
  });

  it('headers: colon in value, trailing CRLF', async () => {
    const r = await polyfill('/fx/headers');
    const n = await fetch('/fx/headers');
    expect(r.headers.get('x-colon')).toBe('a:b:c');
    const keys: string[] = r.headers.keys();
    for (const k of keys) expect(k).toBe(k.toLowerCase());
    expect(keys.indexOf('')).toBe(-1);
    expect(keys.slice().sort()).toEqual(toArray(n.headers.keys()).sort());
  });

  it('headers: entries', async () => {
    const r = await polyfill('/fx/headers');
    expect(r.headers.entries()).toEqual(r.headers.keys().map((k: string) => [k, r.headers.get(k)]));
  });

  // Arrays, as unfetch, that also step like whatwg-fetch's iterators: .next() works, each call starts fresh.
  it('headers: keys / values / entries step with next()', async () => {
    const h = new PolyHeaders({ b: '2', a: '1' });
    const entries = h.entries();
    expect(entries.next()).toEqual({ value: ['a', '1'], done: false });
    expect(entries.next()).toEqual({ value: ['b', '2'], done: false });
    expect(entries.next()).toEqual({ value: undefined, done: true });
    expect(h.values().next()).toEqual({ value: '1', done: false });
    const fetched = (await polyfill('/fx/headers')).headers;
    const first = fetched.keys();
    first.next();
    expect(fetched.keys().next().value).toBe(first[0]);
    const indexes: string[] = [];
    for (const i in first) indexes.push(i);
    expect(indexes).toEqual(first.map((_: string, i: number) => String(i)));
    expect([...first]).toEqual(first.slice());
  });

  it('clone: both readable', async () => {
    const r = await polyfill('/fx/text');
    const c = r.clone();
    expect(c).not.toBe(r);
    expect(await c.text()).toBe('hello fetch');
    expect(await r.text()).toBe('hello fetch');
    expect(c.status).toBe(r.status);
    expect(c.headers.get('content-type')).toBe(r.headers.get('content-type'));
    expect(c.headers.keys()).toEqual(r.headers.keys());
  });

  it('url: follows redirect', async () => {
    const r = await polyfill('/fx/redirect');
    const n = await fetch('/fx/redirect');
    expect(r.url).toBe(n.url);
    expect(r.url.slice(-'/fx/text'.length)).toBe('/fx/text');
  });

  it('json: bad body rejects', async () => {
    const r = await polyfill('/fx/text');
    let p: any;
    expect(() => {
      p = r.json();
    }).not.toThrow();
    await expect(p).rejects.toBeInstanceOf(SyntaxError);
  });

  it('error: network failure rejects with TypeError', async () => {
    const err = await polyfill('http://127.0.0.1:1/').then(
      () => null,
      (e: any) => e,
    );
    expect(err).toBeInstanceOf(TypeError);
    expect(err.message).toBe('Network request failed');
  });

  it('credentials: include sets withCredentials', async () => {
    const cap = captureXhr();
    try {
      await polyfill('/fx/text', { credentials: 'include' });
      expect(cap.xhr.withCredentials).toBe(true);
      await polyfill('/fx/text');
      expect(cap.xhr.withCredentials).toBe(false);
      await polyfill('/fx/text', { credentials: 'same-origin' });
      expect(cap.xhr.withCredentials).toBe(false);
    } finally {
      cap.restore();
    }
  });

  // No closure per request: every request gets the same handler functions, and readystatechange stops at headers.
  it('settle: shared handlers, readystatechange released', async () => {
    const cap = captureXhr();
    try {
      await polyfill('/fx/text');
      const first = cap.xhr;
      await polyfill('/fx/text');
      expect(cap.xhr).not.toBe(first);
      expect(cap.xhr.onload).toBe(first.onload);
      expect(cap.xhr.onerror).toBe(first.onload);
      expect(cap.xhr.onabort).toBe(first.onload);
      expect(cap.xhr.onreadystatechange).toBe(null);
    } finally {
      cap.restore();
    }
  });

  it('blob: type Blob, text round-trips', async () => {
    const b = await (await polyfill('/fx/text')).blob();
    expect(b).toBeInstanceOf(Blob);
    expect(b.size).toBe('hello fetch'.length);
  });

  it('method: defaults to GET, passes others through', async () => {
    expect((await (await polyfill('/fx/echo')).json()).method).toBe('GET');
    expect((await (await polyfill('/fx/echo', { method: 'PUT', body: 'x' })).json()).method).toBe('PUT');
  });
  // whatwg-fetch parity: what it does that its own spec checks don't cover.
  describe('whatwg-fetch parity', () => {
    it('file:// loads with status 0 resolve as 200, ok', async () => {
      await withFakeXhr(0, '{"local":true}', async () => {
        const r = await polyfill('file:///app/data.json');
        expect(r.status).toBe(200);
        expect(r.ok).toBe(true);
        expect(await r.json()).toEqual({ local: true });
      });
    });

    it('http loads with status 0 keep status 0', async () => {
      await withFakeXhr(0, '', async () => {
        const r = await polyfill('/fx/text');
        expect(r.status).toBe(0);
        expect(r.ok).toBe(false);
      });
    });

    it("cache: 'no-store' / 'no-cache' bust GET and HEAD URLs with _=<time>", async () => {
      await withFakeXhr(200, '', async (opened) => {
        await polyfill('/fx/text', { cache: 'no-store' });
        await polyfill('/fx/text?a=1&_=5&b=2', { cache: 'no-cache' });
        await polyfill('/fx/text', { method: 'HEAD', cache: 'no-cache' });
        await polyfill('/fx/echo', { method: 'POST', body: 'x', cache: 'no-store' });
        await polyfill('/fx/text', { cache: 'default' });
        expect(opened[0]).toMatch(/^\/fx\/text\?_=\d+$/);
        expect(opened[1]).toMatch(/^\/fx\/text\?a=1&_=\d+&b=2$/);
        expect(opened[1]).not.toContain('_=5&');
        expect(opened[2]).toMatch(/^\/fx\/text\?_=\d+$/);
        expect(opened[3]).toBe('/fx/echo');
        expect(opened[4]).toBe('/fx/text');
      });
      // Busted as sent; Request.url stays as given (the spec), and request.cache is kept.
      const request = new PolyRequest('/x?y=1', { cache: 'no-store' });
      expect(request.url).toMatch(/\/x\?y=1$/);
      expect(request.cache).toBe('no-store');
      await withFakeXhr(200, '', async (opened) => {
        await polyfill(request);
        expect(opened[0]).toMatch(/\/x\?y=1&_=\d+$/);
      });
    });

    it('Headers is iterable where Symbol exists', () => {
      expect([...new PolyHeaders({ b: '2', a: '1' })]).toEqual([
        ['a', '1'],
        ['b', '2'],
      ]);
    });

    // A signal with no reason (an AbortController polyfill without one): ours makes the AbortError, a
    // DOMException where the engine can construct one, as whatwg-fetch.
    const reasonless = (aborted: boolean): any => {
      const listeners: any[] = [];
      return {
        aborted,
        reason: undefined,
        addEventListener: (_type: string, listener: any) => listeners.push(listener),
        removeEventListener: () => {},
        fire: () => listeners.forEach((listener) => listener()),
      };
    };

    it('abort: already aborted rejects with a DOMException named AbortError', async () => {
      const error: any = await polyfill('/fx/text', { signal: reasonless(true) }).then(null, (e: any) => e);
      expect(error).toBeInstanceOf(DOMException);
      expect(error.name).toBe('AbortError');
    });

    it('abort: mid-request rejects with a DOMException named AbortError', async () => {
      const signal = reasonless(false);
      const pending = polyfill('/fx/text', { signal }).then(null, (e: any) => e);
      signal.fire();
      const error: any = await pending;
      expect(error).toBeInstanceOf(DOMException);
      expect(error.name).toBe('AbortError');
    });

    // A real signal, its add/remove wrapped to count what it still holds: anything left is a finished request kept alive.
    const tracked = (signal: any): Set<any> => {
      const live = new Set<any>();
      const add = signal.addEventListener;
      const remove = signal.removeEventListener;
      signal.addEventListener = function (type: any, fn: any, options?: any) {
        live.add(fn);
        return add.call(this, type, fn, options);
      };
      signal.removeEventListener = function (type: any, fn: any, options?: any) {
        live.delete(fn);
        return remove.call(this, type, fn, options);
      };
      return live;
    };

    it('abort: a long-lived signal holds nothing once its requests load', async () => {
      const page = new AbortController();
      const held = tracked(page.signal);
      await Promise.all(Array.from({ length: 20 }, () => polyfill('/fx/text', { signal: page.signal }).then((r: any) => r.text())));
      expect(held.size).toBe(0);
    });

    it('abort: a signal holds nothing once its request fails', async () => {
      const page = new AbortController();
      const held = tracked(page.signal);
      // Port 1 refuses the connection: the XHR fires error, not load.
      const error: any = await polyfill('http://127.0.0.1:1/', { signal: page.signal }).then(null, (e: any) => e);
      expect(error).toBeInstanceOf(TypeError);
      expect(held.size).toBe(0);
    });

    it('abort: a signal holds nothing once it aborts its request', async () => {
      const page = new AbortController();
      const held = tracked(page.signal);
      const pending = polyfill('/fx/text', { signal: page.signal }).then(null, (e: any) => e);
      page.abort();
      const error: any = await pending;
      expect(error.name).toBe('AbortError');
      expect(held.size).toBe(0);
    });

    it('abort: aborting after the request loaded leaves the response as it was', async () => {
      const page = new AbortController();
      const response: any = await polyfill('/fx/text', { signal: page.signal });
      page.abort();
      expect(response.ok).toBe(true);
      expect(response.status).toBe(200);
    });

    it('Request.referrer, as the spec: about:client, same-origin URLs resolved, others about:client', () => {
      const origin = location.protocol + '//' + location.host;
      expect(new PolyRequest('/x').referrer).toBe('about:client');
      expect(new PolyRequest('/x', { referrer: '/page' }).referrer).toBe(origin + '/page');
      expect(new PolyRequest('/x', { referrer: 'http://elsewhere.test/' }).referrer).toBe('about:client');
      expect(new PolyRequest('/x', { referrer: '' }).referrer).toBe('');
      expect(new PolyRequest(new PolyRequest('/x', { referrer: '' })).referrer).toBe('');
    });

    it('fetch.polyfill is true', () => {
      expect((polyfill as any).polyfill).toBe(true);
    });

    it('a FormData body is kept: formData() returns it, text() rejects', async () => {
      const form = new FormData();
      form.append('a', '1');
      expect(await new PolyResponse(form).formData()).toBe(form);
      expect(await new PolyRequest('/x', { method: 'POST', body: form }).formData()).toBe(form);
      await expect(new PolyResponse(form).text()).rejects.toThrow(TypeError);
    });
  });
});

describe('response headers a cross-origin server did not expose', () => {
  it('reads them as null without asking the XHR, which would log "Refused to get unsafe header"', () => {
    const asked: string[] = [];
    const headers: any = new PolyHeaders();
    headers._xhr = {
      getAllResponseHeaders: () => 'content-type: text/plain\r\nx-exposed: 1\r\n',
      getResponseHeader: (name: string) => {
        asked.push(name.toLowerCase());
        const lower = name.toLowerCase();
        if (lower === 'content-type') {
          return 'text/plain';
        }
        if (lower === 'x-exposed') {
          return '1';
        }
        return null;
      },
    };
    expect(headers.get('Retry-After')).toBe(null);
    expect(headers.has('Retry-After')).toBe(false);
    expect(headers.get('Content-Type')).toBe('text/plain');
    expect(headers.get('X-Exposed')).toBe('1');
    expect(asked).not.toContain('retry-after');
  });
});
