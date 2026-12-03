/* Runs in a Web Worker: no window, no document. Deletes the natives, installs ours, fetches. */
const scope: any = self;
// A worker's globals may sit on its prototype, where delete can't reach: shadow them too.
for (const name of ['fetch', 'Headers', 'Request', 'Response']) {
  delete scope[name];
  if (scope[name] !== undefined) {
    scope[name] = undefined;
  }
}
import('../src/index')
  .then(() => {
    const request = new scope.Request('/fx/text');
    return scope.fetch('/fx/text').then((response: any) =>
      response.text().then((text: string) => {
        scope.postMessage({
          installed: typeof scope.fetch === 'function' && scope.fetch.polyfill === true,
          status: response.status,
          type: response.type,
          text,
          requestUrl: request.url,
        });
      }),
    );
  })
  .catch((error: any) => scope.postMessage({ error: String(error && error.stack ? error.stack : error) }));
