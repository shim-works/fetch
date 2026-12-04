import { Response } from './response.js';
import { createAnchor } from './create-anchor.js';

/* Resolves a URL to check for file://. Made on first use. */
let anchor: any = null;

/*
 * The response fetch() hands back. It shares Response.prototype, so it is
 * `instanceof Response` and has every reader, without going through the public
 * constructor's body handling on every request.
 *
 * Its fields are plain data, set in the same order as Response's. unfetch
 * builds 7 closures and 2 objects per response (and again per clone()); this
 * builds one object. `url` and `headers` are getters on the prototype, so a
 * response that's only .json()'d never builds the URL string or a Headers.
 *
 * Old V8 and JavaScriptCore give each constructor its own object shape, so the
 * readers see three: this, a constructed Response, and a Request. Keep it
 * under four: past that, old V8 drops to a slow generic lookup ("megamorphic").
 */
export function XhrResponse(this: any, xhr: XMLHttpRequest, requestUrl: string) {
  let status = xhr.status;
  /*
   * As whatwg-fetch: a file:// load (a packaged TV app's own JSON) reports
   * status 0, but it did load, so it's 200. The URL is resolved first, so a
   * relative URL inside a file:// app counts. An http response never gets here.
   */
  const isHttpStatus = status >= 200 && status <= 599;
  if (!isHttpStatus) {
    if (anchor === null) {
      anchor = createAnchor();
    }
    anchor.href = requestUrl;
    if (anchor.protocol === 'file:') {
      status = 200;
    }
  }
  this._source = xhr;
  this._requestUrl = requestUrl;
  this._headers = null;
  this.ok = status >= 200 && status < 300;
  this.status = status;
  this.statusText = xhr.statusText;
  this.bodyUsed = false;
}

XhrResponse.prototype = Response.prototype;
