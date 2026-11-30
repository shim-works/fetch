#!/usr/bin/env node
/**
 * Run each built file in a fresh context with no Symbol, as on Safari 7.1/8
 * (Symbol arrived in Safari 9). verify-es5 only checks syntax; this catches
 * helpers the downlevel emits that need runtime features the floor lacks
 * (swc's for...of helper calls [Symbol.iterator]()).
 *
 *   node scripts/check-no-symbol.mjs
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const failures = [];

const floorWindow = () => {
  const win = { XMLHttpRequest: function XMLHttpRequest() {}, Promise, JSON, Object, Function, Array, String, TypeError, Error };
  win.window = win;
  win.self = win;
  return win;
};

// cjs: wrapped in a function like any CommonJS loader, so its top-level vars stay local.
const run = (file, ctx, cjs) => {
  vm.createContext(ctx);
  vm.runInContext('delete this.Symbol;', ctx);
  const source = readFileSync(file, 'utf8');
  try {
    if (cjs) vm.runInContext('(function (module, exports) {' + source + '\n})', ctx, { filename: file })(ctx.module, ctx.module.exports);
    else vm.runInContext(source, ctx, { filename: file });
  } catch (e) {
    failures.push(file + ': ' + e);
    return false;
  }
  return true;
};

// IIFE: installs window.fetch and leaves the shimFetch global, without throwing.
{
  const win = floorWindow();
  if (run('dist/index.global.js', win)) {
    if (typeof win.fetch !== 'function') failures.push('dist/index.global.js: window.fetch not installed');
    if (!win.shimFetch || typeof win.shimFetch.fetch !== 'function') failures.push('dist/index.global.js: shimFetch.fetch missing');
  }
}

// CJS: index installs and exports; ponyfill exports and installs nothing.
for (const [file, installs] of [['dist/index.js', true], ['dist/ponyfill.js', false]]) {
  const win = floorWindow();
  const module = { exports: {} };
  win.module = module;
  if (run(file, win, true)) {
    if (typeof module.exports.fetch !== 'function') failures.push(file + ': exports.fetch missing');
    if (installs !== (typeof win.fetch === 'function')) failures.push(file + ': window.fetch ' + (installs ? 'not installed' : 'installed by the ponyfill'));
  }
}

if (failures.length) {
  for (const f of failures) console.error('  ✗ no-Symbol floor: ' + f);
  process.exit(1);
}
console.log('no-Symbol floor check clean (dist/index.global.js, dist/index.js, dist/ponyfill.js)');
