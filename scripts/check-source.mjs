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

const fetchSrc = code(read('src/fetch.ts'));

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
check(!/\btry\s*\{/.test(fetchSrc), 'hot path: try/catch in src/fetch.ts');

// No regex on the hot path: header parsing is an indexOf scan.
check(!/(?:^|[=(,:!&|?{};]\s*)\/(?![*/])(?:[^/\\\n]|\\.)+\/[gimsuy]*/m.test(fetchSrc), 'hot path: regex literal in src/fetch.ts');
check(!/\bRegExp\s*\(/.test(fetchSrc), 'hot path: RegExp() in src/fetch.ts');

if (failures.length) {
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('source checks clean');
