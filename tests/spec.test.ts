/**
 * bench/spec.js (WPT fetch/api ports, laid out as the Fetch Standard) against
 * the browser's own fetch, then against ours. Native must pass every check whose
 * member it has: a native failure means the port is wrong. Ours is reported, and
 * held to its known gaps: a new failure, or a gap that starts passing, fails the test.
 *
 * Injected as a classic script, not imported: a module is strict, and
 * request-structure.any.js checks read-only attributes by sloppy assignment.
 */
import source from '../bench/spec.js?raw';
import { server } from '@vitest/browser/context';
import { fetch, Headers, Request, Response } from '../src/ponyfill.ts';

type Row = { section: string; name: string; wpt: string | null; status: string; detail: string };
const w: any = window;
const env = { routes: { echo: true, headers: true, notFound: true, redirect: true }, base: '' };

const script = document.createElement('script');
script.textContent = source;
document.head.appendChild(script);

const run = (): Promise<Row[]> => new Promise((resolve) => w.SPEC.run(env, resolve));
const key = (r: Row): string => r.section + ' / ' + r.name;
const report = (label: string, rows: Row[]): void => {
  const by: Record<string, Record<string, number>> = {};
  for (const r of rows) (by[r.section] ||= {})[r.status] = ((by[r.section] || {})[r.status] || 0) + 1;
  console.log(label + '\n' + JSON.stringify(by, null, 1));
  for (const r of rows) if (r.status === 'fail') console.log('FAIL ' + key(r) + ' [' + r.wpt + '] ' + r.detail);
};

/*
 * Native fails, by design: the surface section's array checks are unfetch's
 * surface (keys()/entries() as arrays); natives return iterators.
 */
const BY_DESIGN = ['surface / headers keys lower-case, once each (array)', 'surface / headers entries (array)'];

/* Engine bugs and test-browser setup, per browser: they fail natively, and for ours too where it shares the cause. */
const ENGINE: Record<string, { native: string[]; ours: string[] }> = {
  chromium: {
    native: [
      // crbug.com/571722: Chromium still treats User-Agent as a forbidden request header.
      'request / Adding valid request headers',
      // Chromium ignores RequestInit.window instead of throwing on a non-null one.
      "request / RequestInit's window is not null",
      // Headless Chromium sends no Accept-Language (fetch and XHR alike).
      "fetch / Request through fetch should have a 'accept-language' header",
    ],
    ours: ["fetch / Request through fetch should have a 'accept-language' header"],
  },
  webkit: {
    native: [
      // WebKit's json() rejects with a DOMException named SyntaxError, not a JS SyntaxError.
      'surface / bad json rejects',
      // WebKit rejects with AbortError, not the abort reason, once the fetch is in flight.
      'abort / Aborting rejects with abort reason when aborted after fetch() called',
    ],
    ours: [],
  },
};

/*
 * Ours: spec gaps in src (not fixed here), README "Not supported" items included.
 * Listed so a new failure, or a gap that closes, shows up.
 */
const OURS_KNOWN_FAIL: string[] = [
  // Headers: no ByteString / null / non-object init checks, values not trimmed, set-cookie joined.
  'headers / Create headers with null should throw',
  'headers / Create headers with 1 should throw',
  'headers / Passing null to Headers constructor',
  'headers / Create headers giving bad header value as init argument',
  'headers / Check headers get/delete/has/set with an invalid name (invalidĀ, {})',
  'headers / Check headers set/append with an invalid value invalidĀ',
  'headers / Two properties one of which has an invalid name / value throw',
  'headers / Create headers with not normalized values',
  'headers / Check append method with not normalized values',
  'headers / Check set method with not normalized values',
  'headers / Adding Set-Cookie headers normalizes their value',
  'headers / Headers iterator does not combine set-cookie headers',
  'headers / Headers iterator preserves per header ordering, but sorts keys alphabetically',
  'headers / Headers.prototype.append works for set-cookie',
  // Request: plain writable data props, no header guard, no init validation, no body Content-Type.
  'request / Check method attribute',
  'request / Check url attribute',
  'request / Check headers attribute',
  'request / Check mode attribute',
  'request / Check credentials attribute',
  'request / Adding invalid (forbidden) request headers',
  'request / Adding invalid no-cors request headers',
  'request / Check that request constructor is filtering headers provided as init parameter',
  'request / Check that no-cors request constructor is filtering headers provided as init parameter',
  'request / Request should get its content-type from the body if none is provided',
  'request / Default Content-Type for Request with empty / buffer source / string body',
  'request / Request() with a forbidden method (CONNECT, TRACE, TRACK, any case) must throw',
  "request / RequestInit's window is not null",
  'request / Input URL is not valid',
  'request / Input URL has credentials',
  "request / RequestInit's mode is navigate",
  "request / RequestInit's referrer is invalid",
  "request / RequestInit's method is invalid",
  "request / RequestInit's method is forbidden",
  "request / RequestInit's mode is no-cors and method is not simple",
  "request / RequestInit's cache mode is only-if-cached and mode is not same-origin",
  'request / Request with cache mode: only-if-cached and fetch mode cors',
  'request / Request with cache mode: only-if-cached and fetch mode no-cors',
  'request / Bad referrerPolicy init parameter value',
  'request / Bad mode init parameter value',
  'request / Bad credentials init parameter value',
  'request / Bad cache init parameter value',
  'request / Bad redirect init parameter value',
  // Response: Blob / FormData / URLSearchParams bodies (README: not supported), no statusText / null-body-status checks.
  "response / Initialize Response's body with application/octet-binary",
  "response / Initialize Response's body with multipart/form-data",
  "response / Initialize Response's body with application/x-www-form-urlencoded;charset=UTF-8",
  'response / Default Content-Type for Response with Blob body (no type, empty type, set type)',
  'response / Default Content-Type for Response with URLSearchParams body',
  "response / Throws TypeError when responseInit's statusText is \\n or Ā",
  'response / Throws TypeError when building a response with body and a body status of 204, 205, 304',
  // fetch(): no Request validation up front, so XHR's errors (or none) come through.
  'fetch / Fetch with HEAD with body',
  'fetch / fetch() with an invalid URL rejects with TypeError',
  'fetch / fetch() with a forbidden method rejects with TypeError',
];

describe('spec.js', () => {
  it('native: every implemented check passes', { timeout: 120_000 }, async () => {
    const rows = await run();
    report('native', rows);
    const fails = rows.filter((r) => r.status === 'fail').map(key);
    expect(fails.sort()).toEqual(BY_DESIGN.concat(ENGINE[server.browser].native).sort());
  });

  it('ours: only the known gaps fail', { timeout: 120_000 }, async () => {
    const saved = { fetch: w.fetch, Headers: w.Headers, Request: w.Request, Response: w.Response };
    Object.assign(w, { fetch, Headers, Request, Response });
    let rows: Row[];
    try {
      rows = await run();
    } finally {
      Object.assign(w, saved);
    }
    report('ours', rows);
    const fails = rows.filter((r) => r.status === 'fail').map(key);
    expect(fails.sort()).toEqual(OURS_KNOWN_FAIL.concat(ENGINE[server.browser].ours).sort());
  });
});
