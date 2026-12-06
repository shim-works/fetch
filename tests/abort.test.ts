/**
 * fetch's signal handling against both AbortControllers it meets in the field:
 * the engine's own, and @shim-works/abort-controller (what a Chrome 38–65 TV
 * runs). Every case runs once per pair, on the same fixture endpoints.
 */
import { AbortController as OurController, AbortSignal as OurSignal } from '@shim-works/abort-controller/ponyfill';
import { fetch as polyfill, Request as PolyRequest } from '../src/ponyfill.js';

const PAIRS: [string, any, any][] = [
  ['native', AbortController, AbortSignal],
  ['@shim-works/abort-controller', OurController, OurSignal],
];

// Settles to the error, or to 'resolved' when it didn't reject.
const outcome = (promise: Promise<any>): Promise<any> => promise.then(() => 'resolved', (error: any) => error);

// A signal's add/remove wrapped to count what it still holds: anything left is a finished request kept alive.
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

describe.each(PAIRS)('fetch with %s', (_name, Controller, Signal) => {
  it('rejects with the exact reason given to abort(), mid-request', async () => {
    const c = new Controller();
    const reason = { why: 'screen closed' };
    const pending = outcome(polyfill('/fx/slow?ms=500', { signal: c.signal }));
    c.abort(reason);
    expect(await pending).toBe(reason);
  });

  it('rejects with the exact reason when the signal was aborted first', async () => {
    const c = new Controller();
    const reason = new Error('gone');
    c.abort(reason);
    expect(await outcome(polyfill('/fx/text', { signal: c.signal }))).toBe(reason);
  });

  it('rejects with the signal’s own AbortError when abort() has no reason', async () => {
    const c = new Controller();
    const pending = outcome(polyfill('/fx/slow?ms=500', { signal: c.signal }));
    c.abort();
    const error = await pending;
    expect(error.name).toBe('AbortError');
    expect(error).toBe(c.signal.reason);
  });

  it('rejects for AbortSignal.abort()', async () => {
    const error = await outcome(polyfill('/fx/text', { signal: Signal.abort() }));
    expect(error.name).toBe('AbortError');
  });

  it('rejects with TimeoutError for AbortSignal.timeout()', async () => {
    const error = await outcome(polyfill('/fx/slow?ms=2000', { signal: Signal.timeout(50) }));
    expect(error.name).toBe('TimeoutError');
  });

  it('resolves when AbortSignal.timeout() is longer than the request', async () => {
    const response: any = await polyfill('/fx/text', { signal: Signal.timeout(5000) });
    expect(response.ok).toBe(true);
  });

  it('rejects when either source of AbortSignal.any() aborts', async () => {
    const page = new Controller();
    const request = new Controller();
    const first = outcome(polyfill('/fx/slow?ms=500', { signal: Signal.any([page.signal, request.signal]) }));
    request.abort();
    expect((await first).name).toBe('AbortError');
    const second = outcome(polyfill('/fx/slow?ms=500', { signal: Signal.any([page.signal, new Controller().signal]) }));
    page.abort();
    expect((await second).name).toBe('AbortError');
  });

  it('rejects every request sharing one signal, and holds none of them', async () => {
    const page = new Controller();
    const held = tracked(page.signal);
    const pending = Array.from({ length: 10 }, () => outcome(polyfill('/fx/slow?ms=500', { signal: page.signal })));
    page.abort();
    const errors = await Promise.all(pending);
    expect(errors.every((e: any) => e.name === 'AbortError')).toBe(true);
    expect(held.size).toBe(0);
  });

  it('rejects once, however many times abort() is called', async () => {
    const c = new Controller();
    const pending = outcome(polyfill('/fx/slow?ms=500', { signal: c.signal }));
    c.abort('first');
    c.abort('second');
    expect(await pending).toBe('first');
    expect(c.signal.reason).toBe('first');
  });

  it('aborts a Request’s signal', async () => {
    const c = new Controller();
    const pending = outcome(polyfill(new PolyRequest('/fx/slow?ms=500', { signal: c.signal })));
    c.abort();
    expect((await pending).name).toBe('AbortError');
  });

  it('lets init.signal replace a Request’s signal', async () => {
    const fromRequest = new Controller();
    const fromInit = new Controller();
    const request = new PolyRequest('/fx/slow?ms=200', { signal: fromRequest.signal });
    const pending = outcome(polyfill(request, { signal: fromInit.signal }));
    fromRequest.abort();
    expect(await pending).toBe('resolved');
    const next = outcome(polyfill(request, { signal: fromInit.signal }));
    fromInit.abort();
    expect((await next).name).toBe('AbortError');
  });

  it('runs the caller’s own abort listeners too, with the signal already aborted', async () => {
    const c = new Controller();
    let seen: any = null;
    c.signal.addEventListener('abort', () => (seen = c.signal.aborted));
    const pending = outcome(polyfill('/fx/slow?ms=500', { signal: c.signal }));
    c.abort();
    expect((await pending).name).toBe('AbortError');
    expect(seen).toBe(true);
  });

  it('rejects every body reader with the reason once the signal aborts after the response arrived', async () => {
    for (const reader of ['text', 'json', 'arrayBuffer', 'blob', 'formData']) {
      const c = new Controller();
      const response: any = await polyfill('/fx/text', { signal: c.signal });
      c.abort('left the screen');
      expect(await outcome(response[reader]())).toBe('left the screen');
    }
  });

  it('rejects a second read the same way, not with "already read"', async () => {
    const c = new Controller();
    const response: any = await polyfill('/fx/text', { signal: c.signal });
    c.abort();
    expect((await outcome(response.text())).name).toBe('AbortError');
    expect((await outcome(response.text())).name).toBe('AbortError');
  });

  it('keeps a body that was read before the abort', async () => {
    const c = new Controller();
    const response: any = await polyfill('/fx/text', { signal: c.signal });
    const text = response.text();
    c.abort();
    expect(typeof (await text)).toBe('string');
  });

  it('aborts a request from inside another request’s handler on the same signal', async () => {
    const page = new Controller();
    const slow = outcome(polyfill('/fx/slow?ms=1000', { signal: page.signal }));
    const fast: any = await polyfill('/fx/text', { signal: page.signal });
    const body = fast.text();
    page.abort();
    expect((await slow).name).toBe('AbortError');
    expect(typeof (await body)).toBe('string');
  });

  it('aborts a chain: one signal’s listener aborting another request’s controller', async () => {
    const screen = new Controller();
    const rail = new Controller();
    screen.signal.addEventListener('abort', () => rail.abort());
    const a = outcome(polyfill('/fx/slow?ms=500', { signal: screen.signal }));
    const b = outcome(polyfill('/fx/slow?ms=500', { signal: rail.signal }));
    screen.abort();
    const errors = await Promise.all([a, b]);
    expect(errors.map((e: any) => e.name)).toEqual(['AbortError', 'AbortError']);
  });

  it('removes its listener once a request fails on the network', async () => {
    const c = new Controller();
    const held = tracked(c.signal);
    const error = await outcome(polyfill('http://127.0.0.1:1/', { signal: c.signal }));
    expect(error).toBeInstanceOf(TypeError);
    expect(held.size).toBe(0);
  });

  it('removes its listener once a request is timed out', async () => {
    const signal = Signal.timeout(50);
    const held = tracked(signal);
    await outcome(polyfill('/fx/slow?ms=2000', { signal }));
    expect(held.size).toBe(0);
  });
});
