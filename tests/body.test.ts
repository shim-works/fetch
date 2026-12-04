/**
 * Binary-safe bodies: arrayBuffer(), blob() with the response's type, and the
 * conversions between text and bytes, against native fetch on the same route.
 * The inlined JS UTF-8 fallbacks (engines without TextEncoder/TextDecoder: Safari
 * < 10.1) are checked against the native codecs on hostile input, through
 * arrayBuffer() and text() with the natives hidden.
 */
import { fetch as polyfill, Response as PolyResponse } from '../src/ponyfill.js';

const bytes = async (p: Promise<ArrayBuffer>): Promise<number[]> => Array.from(new Uint8Array(await p));

describe('body — polyfill vs native', () => {
  it('arrayBuffer: binary bytes match native', async () => {
    const ours = await bytes((await polyfill('/fx/binary')).arrayBuffer());
    const native = await bytes((await fetch('/fx/binary')).arrayBuffer());
    expect(ours.length).toBe(65536);
    expect(ours).toEqual(native);
    expect(ours[255]).toBe(255);
  });

  it('arrayBuffer: utf-8 text gives utf-8 bytes', async () => {
    expect(await bytes((await polyfill('/fx/utf8')).arrayBuffer())).toEqual(await bytes((await fetch('/fx/utf8')).arrayBuffer()));
  });

  it('arrayBuffer: json route matches native', async () => {
    expect(await bytes((await polyfill('/fx/json-small')).arrayBuffer())).toEqual(await bytes((await fetch('/fx/json-small')).arrayBuffer()));
  });

  it('arrayBuffer: a clone gets its own bytes', async () => {
    const r = await polyfill('/fx/binary');
    const c = r.clone();
    const a = await r.arrayBuffer();
    new Uint8Array(a)[0] = 99;
    const b = await c.arrayBuffer();
    expect(b).not.toBe(a);
    expect(new Uint8Array(b)[0]).toBe(0);
  });

  it('arrayBuffer: no clone, no copy', async () => {
    const r = await polyfill('/fx/binary');
    expect(await r.arrayBuffer()).toBe(r._source.response);
  });

  it('bodyUsed: a body reads once, a null body never counts as read', async () => {
    const r = await polyfill('/fx/text');
    expect(r.bodyUsed).toBe(false);
    expect(await r.text()).toBe('hello fetch');
    expect(r.bodyUsed).toBe(true);
    await expect(r.json()).rejects.toThrow(TypeError);
    expect(() => r.clone()).toThrow(TypeError);
    const empty = new (PolyResponse as any)();
    expect(await empty.text()).toBe('');
    expect(await empty.text()).toBe('');
    expect(empty.bodyUsed).toBe(false);
  });

  it('text: binary route matches native (lossy decode)', async () => {
    expect(await (await polyfill('/fx/binary')).text()).toBe(await (await fetch('/fx/binary')).text());
  });

  it('text: utf-8 route matches native', async () => {
    expect(await (await polyfill('/fx/utf8')).text()).toBe(await (await fetch('/fx/utf8')).text());
  });

  it('blob: binary size, type and bytes', async () => {
    const b = await (await polyfill('/fx/binary')).blob();
    expect(b.size).toBe(65536);
    expect(b.type).toBe('application/octet-stream');
    expect(await bytes(new Response(b).arrayBuffer())).toEqual(await bytes((await fetch('/fx/binary')).arrayBuffer()));
  });

  it('blob: text type from content-type', async () => {
    const r = await polyfill('/fx/text');
    const b = await r.blob();
    expect(b.type).toBe(r.headers.get('content-type'));
    expect(b.size).toBe('hello fetch'.length);
  });

  it('settle: readystatechange handler released too', async () => {
    const proto: any = XMLHttpRequest.prototype;
    const send = proto.send;
    let xhr: any = null;
    proto.send = function (this: any, body: any) {
      xhr = this;
      return send.call(this, body);
    };
    try {
      await polyfill('/fx/binary');
      expect(xhr.onreadystatechange).toBe(null);
    } finally {
      proto.send = send;
    }
  });
});

describe('utf-8 fallbacks match TextEncoder / TextDecoder', () => {
  /* Runs with window.TextEncoder / TextDecoder gone, as on Safari < 10.1. */
  const withoutNativeCodecs = async <T>(run: () => Promise<T>): Promise<T> => {
    const page = window as any;
    const { TextEncoder: NativeEncoder, TextDecoder: NativeDecoder } = page;
    page.TextEncoder = undefined;
    page.TextDecoder = undefined;
    try {
      return await run();
    } finally {
      page.TextEncoder = NativeEncoder;
      page.TextDecoder = NativeDecoder;
    }
  };
  const encodeJs = async (text: string): Promise<number[]> =>
    Array.from(new Uint8Array(await withoutNativeCodecs(() => new (PolyResponse as any)(text).arrayBuffer())));
  const decodeJs = (input: Uint8Array): Promise<string> => withoutNativeCodecs(() => new (PolyResponse as any)(input).text());

  const strings = ['', 'ascii', 'héllo', '世界', '😀', '\ud800', 'a\udc00b', '\ud83d', '\ud83dx\ude00', 'end\ud800'];
  for (const s of strings) {
    it('encode ' + JSON.stringify(s), async () => {
      expect(await encodeJs(s)).toEqual(Array.from(new TextEncoder().encode(s)));
    });
  }

  const sequences: number[][] = [
    [],
    [0x61, 0x62],
    [0xc3, 0xa9],
    [0xe4, 0xb8, 0x96],
    [0xf0, 0x9f, 0x98, 0x80],
    [0xff],
    [0xc3],
    [0xe4, 0xb8],
    [0xc0, 0x80],
    [0xed, 0xa0, 0x80],
    [0xf4, 0x90, 0x80, 0x80],
    [0xf0, 0x80, 0x80],
    [0xe0, 0x80, 0x41],
    [0x80, 0xbf, 0x41],
    [0xf0, 0x9f, 0x41, 0x98, 0x80],
  ];
  for (const seq of sequences) {
    it('decode ' + JSON.stringify(seq), async () => {
      expect(await decodeJs(new Uint8Array(seq))).toBe(new TextDecoder().decode(new Uint8Array(seq)));
    });
  }

  it('decode every byte 0..255, twice over (chunk boundary)', async () => {
    const all = new Uint8Array(70000);
    for (let i = 0; i < all.length; i++) {
      all[i] = (i * 7) % 256;
    }
    expect(await decodeJs(all)).toBe(new TextDecoder().decode(all));
  });
});
