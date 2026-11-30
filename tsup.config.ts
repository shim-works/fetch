import { defineConfig } from 'tsup';

export default defineConfig([
  /*
   * cjs + esm for bundlers. Two entries, unfetch's shape: `index` installs
   * window.fetch when it's missing, `ponyfill` only exports. `npm run build`
   * lowers every output to ES5: a bundler that skips node_modules would
   * otherwise ship `const` and arrows to Chrome 38.
   */
  {
    entry: ['src/index.ts', 'src/ponyfill.ts'],
    format: ['cjs', 'esm'],
    dts: true,
    clean: true,
  },

  /*
   * dist/index.global.js: an IIFE for <script> tags, since the floor engines have
   * no modules. Lowered to ES5 and checked afterwards, as spackle does.
   */
  {
    entry: { index: 'src/index.ts' },
    format: ['iife'],
    globalName: 'shimFetch',
    target: 'es2020',
    dts: false,
    clean: false,
  },
]);
