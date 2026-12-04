/*
 * Stamps `__polyfilled` on an installed function so spackle-verify can tell it
 * from a native one. The stamp can't be changed once set, so stamping twice
 * (the polyfill installed twice) throws; that's expected and ignored.
 */
export const mark = (fn: any): void => {
  try {
    Object.defineProperty(fn, '__polyfilled', { value: true });
  } catch (e) {
    // Silent on purpose: the function is already stamped, or frozen. Either way it stays usable.
  }
};
