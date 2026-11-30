/**
 * Parity with unfetch itself: same route, same answers. This is the spec's
 * "unfetch test cases, run against both", done against the real library
 * instead of porting its jest XHR mocks.
 */
// @ts-expect-error -- unfetch ships no types for its source entry
import unfetch from 'unfetch/src/index.mjs';
import { fetch as ours } from '../src/fetch.js';

const ROUTES = ['/fx/json-small', '/fx/text', '/fx/headers', '/fx/status/404', '/fx/redirect', '/fx/echo'];

describe('fetch — parity with unfetch 5', () => {
  for (const route of ROUTES) {
    it('same answers: ' + route, async () => {
      const a = await ours(route);
      const b = await unfetch(route);
      expect(a.status).toBe(b.status);
      expect(a.ok).toBe(b.ok);
      expect(a.statusText).toBe(b.statusText);
      expect(a.url).toBe(b.url);
      expect(a.headers.get('content-type')).toBe(b.headers.get('content-type'));
      expect(a.headers.keys().slice().sort()).toEqual(b.headers.keys().slice().sort());
      expect(await a.text()).toBe(await b.text());
    });
  }

  it('same json', async () => {
    expect(await (await ours('/fx/json-small')).json()).toEqual(await (await unfetch('/fx/json-small')).json());
  });

  it('same POST', async () => {
    const init = { method: 'POST', headers: { 'X-Token': 'abc' }, body: 'payload' };
    expect(await (await ours('/fx/echo', init)).json()).toEqual(await (await unfetch('/fx/echo', init)).json());
  });
});
