/**
 * The fetch island against native fetch, side by side on the same fixture
 * endpoint (spackle's polyfill-vs-native style). Fixture routes:
 * fixtures/endpoints.mjs, served by the vitest dev server.
 */
import { fetch as polyfill, Headers as PolyHeaders } from '../src/fetch.js';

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
});
