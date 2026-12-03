/**
 * In a Web Worker, as whatwg-fetch and unfetch install there: globals on self,
 * URLs resolved without a document.
 */
describe('worker', () => {
  it('installs on self and fetches, with no window or document', async () => {
    const worker = new Worker(new URL('./fetch-worker.ts', import.meta.url), { type: 'module' });
    const result: any = await new Promise((resolve) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = (e) => resolve({ error: e.message });
    });
    worker.terminate();
    expect(result.error).toBeUndefined();
    expect(result.installed).toBe(true);
    expect(result.status).toBe(200);
    expect(result.type).toBe('basic');
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.requestUrl).toBe(location.origin + '/fx/text');
  });
});
