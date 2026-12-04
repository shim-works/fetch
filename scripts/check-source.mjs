#!/usr/bin/env node
/**
 * Source checks: facts about the files in src/, not about any engine. Run by
 * `npm run lint` (browsers have no fs).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(resolve(root, f), 'utf8');
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

// Strip comments and string literals so only real code is matched.
const code = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");

// The runtime: every file but the install primitives (define.ts, mark.ts), which run once at load.
const RUNTIME = [
  'src/fetch.ts',
  'src/headers.ts',
  'src/request.ts',
  'src/response.ts',
  'src/xhr-response.ts',
  'src/create-anchor.ts',
  'src/empty-body.ts',
  'src/is-supported.ts',
];
const fetchSrc = code(read('src/fetch.ts'));
const runtimeSrc = RUNTIME.map((f) => code(read(f))).join('\n');

/*
 * Self-shadowing: inside a module exporting `fetch`, a bare `typeof fetch`
 * tests the polyfill against itself. Read `window`.
 */
check(!/(?<![.\w$])typeof\s+fetch\b/.test(fetchSrc), 'self-shadowing: src/fetch.ts probes bare `typeof fetch`, read window.fetch');

// The ponyfill entry touches no globals.
check(!/define/.test(code(read('src/ponyfill.ts'))), 'ponyfill: src/ponyfill.ts must not use define()');

/*
 * No try/catch in src/fetch.ts: old V8 (Crankshaft) won't optimise a function
 * holding one, and json() parses in a reaction instead
 * (a promise rejected before it has a handler froze Chromium 41, see R.json).
 */
check(!/\btry\s*\{/.test(runtimeSrc), 'hot path: try/catch in the runtime (src/, but define.ts and mark.ts)');

// No regex on the hot path: header parsing is an indexOf scan.
check(!/(?:^|[=(,:!&|?{};]\s*)\/(?![*/])(?:[^/\\\n]|\\.)+\/[gimsuy]*/m.test(runtimeSrc), 'hot path: regex literal in the runtime');
check(!/\bRegExp\s*\(/.test(runtimeSrc), 'hot path: RegExp() in the runtime');

/* Style: every if / else / for / while body in braces, no one-line `if (x) return`. */
check(
  !/^\s*(?:\} )?(?:if|else if|for|while) \(.*\)\s*[^{\s].*;\s*$|^\s*(?:\} )?else (?!if\b)[^{\s]/m.test(runtimeSrc),
  'style: brace-less if / else / for / while body in the runtime',
);

/*
 * Inline, spackle's island rule: no module-level helper in the runtime, only the
 * exports and these, each measured (Chromium 41 churn, emulator, medians of 5,
 * 2 Dec 2026). Old V8 allocates a function's scope on entry whenever any inner
 * function reads its variables, so an inlined closure costs every call:
 *   startRequest, onHeadersReceived, onSettled: as per-request closures,
 *     +8.6 MB garbage, a full GC back, GC pause 10.5 -> 30.1 ms, +30% time.
 *   loadBlob: inside text() / arrayBuffer(), +4 MB garbage, though no blob is read.
 *   iteratorNext: the one next() every keys / values / entries array shares;
 *     set up per call instead, +4 MB.
 *   createAnchor: not measured, and needs none: it runs once per file, on
 *     first use, never per request. It's shared because the split into one
 *     file per class (Dec 2026) would otherwise copy the worker fallback three times.
 * A new exception needs a measurement like these.
 */
{
  const allowed = ['isSupported', 'fetch', 'startRequest', 'onHeadersReceived', 'onSettled', 'loadBlob', 'iteratorNext', 'createAnchor'];
  const helpers = [...runtimeSrc.matchAll(/^(?:export )?(?:const|let|var) ([A-Za-z_$][\w$]*) = (?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]*)?=>/gm)]
    .map((m) => m[1])
    .concat([...runtimeSrc.matchAll(/^(?:export )?function ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]))
    .filter((name) => allowed.indexOf(name) === -1 && !/^[A-Z]/.test(name));
  check(helpers.length === 0, 'inline: helper functions in the runtime: ' + helpers.join(', '));
}

if (failures.length) {
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('source checks clean');
