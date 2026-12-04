import { mark } from './mark.js';

/*
 * Installs a method or constructor the way the browser's own are: not
 * enumerable, so `for (const key in window)` doesn't list it. A locked-down
 * owner (frozen by the page) costs that one member, not the whole install.
 */
export const define = (owner: any, key: any, value: any): void => {
  try {
    Object.defineProperty(owner, key, { value: value, writable: true, enumerable: false, configurable: true });
  } catch (e) {
    console.warn('@shim-works: could not install ' + String(key) + ', its owner is locked', e);
    return;
  }
  try {
    Object.defineProperty(value, 'name', { value: key, configurable: true });
  } catch (e) {
    // Silent on purpose: before ES2015 a function's name can't be changed (Chrome 38 throws here every load).
  }
  mark(value);
};
