import { defineConfig } from 'vitest/config';
// @ts-expect-error -- plain .mjs fixture module, no types
import { handle } from './fixtures/endpoints.mjs';

/**
 * Real browsers only, as spackle: Playwright Chromium and WebKit. Neither reaches
 * the Chrome 38 / Safari 7.1 floor; an emulator bench (kept private) covers old engines.
 * The fixture endpoints are served by the same dev server the tests load from,
 * so every request is same-origin.
 */
export default defineConfig({
  plugins: [
    {
      name: 'fixtures',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!handle(req, res)) next();
        });
      },
    },
  ],
  test: {
    globals: true,
    include: ['tests/**/*.test.ts'],
    browser: {
      enabled: true,
      provider: 'playwright',
      headless: true,
      screenshotFailures: false,
      instances: [{ browser: 'chromium' }, { browser: 'webkit' }],
    },
  },
});
