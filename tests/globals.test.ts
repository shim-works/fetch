/**
 * Headers / Request / Response against the browser's own, side by side. Where
 * ours differs on purpose (arrays from keys()/entries(), response headers in
 * first-seen order), the test says so.
 */
import { fetch, Headers, Request, Response } from '../src/ponyfill.ts';

const w: any = window;
const P: any = { fetch, Headers, Request, Response };
const N: any = { fetch: w.fetch.bind(w), Headers: w.Headers, Request: w.Request, Response: w.Response };
const both = (run: (g: any) => any): void => {
  for (const g of [P, N]) run(g);
};
const list = (x: any): any[] => Array.from(x);

describe('Headers', () => {
  it('Headers: record, pairs and Headers init, case-insensitive', () => {
    both((g) => {
      const a = new g.Headers({ 'X-A': '1', 'content-type': 'text/plain' });
      expect(a.get('x-a')).toBe('1');
      expect(a.get('Content-Type')).toBe('text/plain');
      const b = new g.Headers([['X-B', '2'], ['x-b', '3']]);
      expect(b.get('X-B')).toBe('2, 3');
      const c = new g.Headers(a);
      expect(c.get('x-a')).toBe('1');
      a.set('x-a', 'changed');
      expect(c.get('x-a')).toBe('1');
    });
  });

  it('Headers: append joins, set replaces, delete removes, has', () => {
    both((g) => {
      const h = new g.Headers();
      h.append('X-M', 'a');
      h.append('x-m', 'b');
      expect(h.get('x-m')).toBe('a, b');
      h.set('X-M', 'c');
      expect(h.get('x-m')).toBe('c');
      expect(h.has('X-m')).toBe(true);
      h.delete('x-M');
      expect(h.has('x-m')).toBe(false);
      expect(h.get('x-m')).toBe(null);
    });
  });

  it('Headers: sorted lower-case keys, values, entries, forEach', () => {
    both((g) => {
      const h = new g.Headers({ 'X-B': '2', 'X-A': '1' });
      expect(list(h.keys())).toEqual(['x-a', 'x-b']);
      expect(list(h.values())).toEqual(['1', '2']);
      expect(list(h.entries())).toEqual([['x-a', '1'], ['x-b', '2']]);
      const seen: any[] = [];
      h.forEach(function (this: any, v: string, k: string, o: any) {
        seen.push([k, v, o === h, this]);
      }, 'ctx');
      expect(seen.map((s) => s.slice(0, 3))).toEqual([['x-a', '1', true], ['x-b', '2', true]]);
      expect(String(seen[0][3])).toBe('ctx');
    });
  });

  it('Headers: keys()/entries() are arrays (unfetch), natives iterators', () => {
    expect(Array.isArray(new Headers({ a: '1' }).keys())).toBe(true);
  });

  it('Headers: invalid name or value throws TypeError', () => {
    both((g) => {
      expect(() => new g.Headers({ 'bad name': '1' })).toThrow(TypeError);
      expect(() => new g.Headers({ '': '1' })).toThrow(TypeError);
      expect(() => new g.Headers({ 'x-a': 'a\nb' })).toThrow(TypeError);
      expect(() => new g.Headers([['only-name']])).toThrow(TypeError);
    });
  });

  it('Headers: response headers are Headers, immutable, read-through', async () => {
    for (const g of [P, N]) {
      const r = await g.fetch('/fx/headers');
      expect(r.headers instanceof g.Headers).toBe(true);
      expect(r.headers.get('X-Multi')).toBe('a, b');
      expect(() => r.headers.set('x-a', '1')).toThrow(TypeError);
      expect(() => r.headers.append('x-a', '1')).toThrow(TypeError);
      expect(() => r.headers.delete('x-multi')).toThrow(TypeError);
      const copy = new g.Headers(r.headers);
      expect(copy.get('x-multi')).toBe('a, b');
      copy.set('x-multi', 'c');
      expect(r.headers.get('x-multi')).toBe('a, b');
      expect(list(r.headers.values())).toEqual(list(r.headers.keys()).map((k: string) => r.headers.get(k)));
    }
  });
});

describe('Request', () => {
  it('Request: absolute url, normalised method, defaults', () => {
    both((g) => {
      const r = new g.Request('/fx/text');
      expect(r.url).toBe(location.origin + '/fx/text');
      expect(r.method).toBe('GET');
      expect(r.credentials).toBe('same-origin');
      expect(r.mode).toBe('cors');
      expect(r.headers instanceof g.Headers).toBe(true);
      expect(new g.Request('/x', { method: 'post' }).method).toBe('POST');
      expect(new g.Request('/x', { method: 'patch' }).method).toBe('patch');
    });
  });

  it('Request: from a Request, init overrides; clone copies', () => {
    both((g) => {
      const a = new g.Request('/fx/echo', { method: 'POST', headers: { 'X-A': '1' }, credentials: 'include' });
      const b = new g.Request(a, { headers: { 'X-B': '2' } });
      expect(b.url).toBe(a.url);
      expect(b.method).toBe('POST');
      expect(b.credentials).toBe('include');
      expect(b.headers.get('x-b')).toBe('2');
      expect(b.headers.has('x-a')).toBe(false);
      const c = a.clone();
      expect(c).not.toBe(a);
      expect(c.headers).not.toBe(a.headers);
      expect(c.headers.get('x-a')).toBe('1');
    });
  });

  it('Request: GET/HEAD with a body throws TypeError', () => {
    both((g) => {
      expect(() => new g.Request('/x', { body: 'b' })).toThrow(TypeError);
      expect(() => new g.Request('/x', { method: 'HEAD', body: 'b' })).toThrow(TypeError);
    });
  });

  it('fetch(Request): method, headers, body sent', async () => {
    for (const g of [P, N]) {
      const req = new g.Request('/fx/echo', { method: 'POST', headers: { 'X-Token': 'abc' }, body: 'payload' });
      const e = await (await g.fetch(req)).json();
      expect([e.method, e.headers['x-token'], e.body]).toEqual(['POST', 'abc', 'payload']);
    }
  });

  it('fetch(Request, init): init wins', async () => {
    for (const g of [P, N]) {
      const req = new g.Request('/fx/echo', { method: 'POST', headers: { 'X-Token': 'abc' }, body: 'payload' });
      const e = await (await g.fetch(req, { method: 'PUT', body: 'other' })).json();
      expect([e.method, e.headers['x-token'], e.body]).toEqual(['PUT', 'abc', 'other']);
    }
  });

  it('fetch(url, { headers: Headers | pairs })', async () => {
    for (const g of [P, N]) {
      const a = await (await g.fetch('/fx/echo', { method: 'POST', body: 'x', headers: new g.Headers({ 'X-A': '1' }) })).json();
      const b = await (await g.fetch('/fx/echo', { method: 'POST', body: 'x', headers: [['X-B', '2']] })).json();
      expect([a.headers['x-a'], b.headers['x-b']]).toEqual(['1', '2']);
    }
  });
});

describe('Response', () => {
  it('Response: string body, defaults, text/plain type', async () => {
    for (const g of [P, N]) {
      const r = new g.Response('hi');
      expect([r.status, r.ok, r.statusText, r.url]).toEqual([200, true, '', '']);
      expect(r.headers.get('content-type')).toBe('text/plain;charset=UTF-8');
      expect(await r.text()).toBe('hi');
      expect(r instanceof g.Response).toBe(true);
    }
  });

  it('Response: init status, statusText, headers; json()', async () => {
    for (const g of [P, N]) {
      const r = new g.Response('{"a":1}', { status: 404, statusText: 'Nope', headers: { 'Content-Type': 'application/json' } });
      expect([r.status, r.ok, r.statusText, r.headers.get('content-type')]).toEqual([404, false, 'Nope', 'application/json']);
      expect(await r.json()).toEqual({ a: 1 });
    }
  });

  it('Response: no body reads as empty', async () => {
    for (const g of [P, N]) {
      expect(await new g.Response(null).text()).toBe('');
      expect(await new g.Response().text()).toBe('');
      expect(new g.Response(null).headers.has('content-type')).toBe(false);
    }
  });

  it('Response: ArrayBuffer and view bodies, copied', async () => {
    for (const g of [P, N]) {
      const bytes = new Uint8Array([0, 1, 2, 255, 7, 8]);
      const view = bytes.subarray(1, 4);
      const r1 = new g.Response(bytes.buffer);
      const r2 = new g.Response(view);
      expect(list(new Uint8Array(await r2.arrayBuffer()))).toEqual([1, 2, 255]);
      // The spec copies at construction; WebKit's native doesn't, so ours only.
      if (g === P) {
        bytes[0] = 99;
        expect(list(new Uint8Array(await r1.arrayBuffer()))).toEqual([0, 1, 2, 255, 7, 8]);
      }
      expect(await new g.Response(new TextEncoder().encode('hé')).text()).toBe('hé');
      expect((await new g.Response(bytes.buffer, { headers: { 'Content-Type': 'x/y' } }).blob()).type).toBe('x/y');
    }
  });

  it('Response: status outside 200-599 throws RangeError', () => {
    both((g) => {
      expect(() => new g.Response('', { status: 199 })).toThrow(RangeError);
      expect(() => new g.Response('', { status: 600 })).toThrow(RangeError);
    });
  });

  it('Response: clone of a constructed response', async () => {
    for (const g of [P, N]) {
      const r = new g.Response('body', { status: 201, headers: { 'X-A': '1' } });
      const c = r.clone();
      expect([c.status, c.headers.get('x-a'), c.headers.get('content-type')]).toEqual([201, '1', 'text/plain;charset=UTF-8']);
      expect(c.headers).not.toBe(r.headers);
      expect(await c.text()).toBe('body');
    }
  });

  it('fetched response is instanceof Response', async () => {
    for (const g of [P, N]) expect((await g.fetch('/fx/text')) instanceof g.Response).toBe(true);
  });
});
