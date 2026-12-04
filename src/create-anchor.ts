/*
 * Something with an `href` that resolves relative URLs, and a `protocol`.
 *
 * On a page that's an <a> element: set href, read it back, and the browser has
 * resolved it against the page. A Web Worker has no document, so there it's a
 * small object doing the same with URL, against the worker's location.
 *
 * Each file that resolves URLs makes its own, once, on first use.
 */
function UrlAnchor(this: any) {
  this._url = null;
}
Object.defineProperty(UrlAnchor.prototype, 'href', {
  get: function (this: any): string {
    return this._url.href;
  },
  set: function (this: any, value: string) {
    this._url = new URL(value, self.location.href);
  },
});
Object.defineProperty(UrlAnchor.prototype, 'protocol', {
  get: function (this: any): string {
    return this._url.protocol;
  },
});

export const createAnchor = (): any => {
  if (typeof document !== 'undefined') {
    return document.createElement('a');
  }
  return new (UrlAnchor as any)();
};
