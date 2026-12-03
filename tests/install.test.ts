/**
 * The two entries: `index` installs window.fetch only when it's missing, marked
 * like spackle's members; `ponyfill` never touches globals. Each import gets its
 * own query string so the module evaluates fresh.
 */
const w: any = window;
const native = w.fetch;

const GLOBALS = ['Headers', 'Request', 'Response'];
const natives = GLOBALS.map((n) => w[n]);

// Installs replace Headers / Request / Response too: put the natives back after.
const withoutFetch = async (run: () => Promise<void>): Promise<void> => {
  delete w.fetch;
  try {
    await run();
  } finally {
    w.fetch = native;
    GLOBALS.forEach((n, i) => (w[n] = natives[i]));
  }
};

describe('install', () => {
  it('install: installs when fetch missing', async () => {
    await withoutFetch(async () => {
      await import('../src/index.ts?missing');
      expect(typeof w.fetch).toBe('function');
      expect(w.fetch).not.toBe(native);
    });
  });

  it('install: marked __polyfilled', async () => {
    await withoutFetch(async () => {
      await import('../src/index.ts?marked');
      expect(w.fetch.__polyfilled).toBe(true);
      expect(Object.keys(w).indexOf('fetch')).toBe(-1);
      expect(w.fetch.name).toBe('fetch');
    });
  });

  it('install: installed fetch works', async () => {
    await withoutFetch(async () => {
      await import('../src/index.ts?works');
      expect(await (await w.fetch('/fx/text')).text()).toBe('hello fetch');
    });
  });

  it('install: Headers, Request, Response go in with fetch', async () => {
    await withoutFetch(async () => {
      await import('../src/index.ts?globals');
      for (let i = 0; i < GLOBALS.length; i++) {
        expect(w[GLOBALS[i]]).not.toBe(natives[i]);
        expect(w[GLOBALS[i]].__polyfilled).toBe(true);
        expect(w[GLOBALS[i]].name).toBe(GLOBALS[i]);
      }
      expect((await w.fetch('/fx/text')) instanceof w.Response).toBe(true);
    });
  });

  it('install: leaves native alone', async () => {
    await import('../src/index.ts?present');
    expect(w.fetch).toBe(native);
  });

  // Another polyfill (whatwg-fetch, unfetch) loaded first counts as fetch: ours steps aside, as theirs do for ours.
  it('install: another fetch polyfill already in place is left alone', async () => {
    await withoutFetch(async () => {
      const theirs: any = () => Promise.resolve();
      theirs.polyfill = true;
      w.fetch = theirs;
      await import('../src/index.ts?theirs');
      expect(w.fetch).toBe(theirs);
      expect(w.Headers).toBe(natives[0]);
    });
  });

  it('ponyfill: no globals', async () => {
    await withoutFetch(async () => {
      const mod: any = await import('../src/ponyfill.ts?p');
      expect(w.fetch).toBe(undefined);
      expect(typeof mod.fetch).toBe('function');
    });
  });
});
