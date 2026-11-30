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
 * try/catch stops old V8 (Crankshaft) optimising the whole function. The one
 * that's needed lives alone in parseJson.
 */
{
  const tries = [...fetchSrc.matchAll(/\btry\s*\{/g)].length;
  const parseJson = /const parseJson = [\s\S]*?\n\};/.exec(fetchSrc);
  const inParseJson = parseJson ? [...parseJson[0].matchAll(/\btry\s*\{/g)].length : 0;
  check(tries === inParseJson, 'hot path: try/catch in src/fetch.ts outside parseJson');
}

// No regex on the hot path: header parsing is an indexOf scan.
check(!/(?:^|[=(,:!&|?{};]\s*)\/(?![*/])(?:[^/\\\n]|\\.)+\/[gimsuy]*/m.test(fetchSrc), 'hot path: regex literal in src/fetch.ts');
check(!/\bRegExp\s*\(/.test(fetchSrc), 'hot path: RegExp() in src/fetch.ts');

if (failures.length) {
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('source checks clean');
