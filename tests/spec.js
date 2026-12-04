/*
 * On-device spec checks for fetch, laid out as the WHATWG Fetch Standard and
 * ported from web-platform-tests fetch/api/ (each check cites its WPT file).
 * ES5 by hand, Chrome 38 floor; no 'use strict' (request-structure.any.js
 * checks read-only attributes by plain assignment, as WPT does in sloppy mode).
 *
 *   window.SPEC.sections   [{ id, title, href, checks: [{ name, wpt, needs?, member?, run(G) }] }]
 *   window.SPEC.run(env, done)
 *     env  = { routes: { echo, headers, notFound, redirect }, base: '' }
 *     done(results), results = [{ section, name, wpt, status, detail }],
 *     status 'pass' | 'fail' | 'n/a' (a route env lacks) | 'not-implemented' (member absent)
 *
 * G = { fetch, Headers, Request, Response, AbortController, AbortSignal, base },
 * read off window when run() starts. A check resolves '' for pass or a detail.
 *
 * Ported faithfully, minus what ES5 / an old engine can't express: Symbol.iterator
 * and iterator-prototype shape, Proxy operation-order logs, for-of. keys() /
 * entries() / values() may return an iterator (spec) or an array (unfetch, ours):
 * both are drained the same way. Live-iterator mutation tests are not ported.
 *
 * Chromium 41 froze on a promise rejected before a handler was attached: every
 * promise a check makes that may reject gets its handler in the same tick.
 */
(function () {
  var TIMEOUT = 5000;
  var SPEC_URL = 'https://fetch.spec.whatwg.org/';

  /* ---- assertions: throw { spec: detail } ---- */

  function show(v) {
    if (typeof v === 'string') return JSON.stringify(v);
    if (v && typeof v === 'object') {
      if (typeof v.name === 'string' && 'message' in v) return v.name + ': ' + v.message;
      try { return JSON.stringify(v); } catch (e) { return String(v); }
    }
    return String(v);
  }
  function A(msg) { return { spec: msg }; }
  function eq(a, b, m) {
    if (a !== b) throw A((m ? m + ': ' : '') + 'got ' + show(a) + ', want ' + show(b));
  }
  function ne(a, b, m) {
    if (a === b) throw A((m ? m + ': ' : '') + 'got ' + show(a) + ', want anything else');
  }
  function ok(c, m) { if (!c) throw A(m || 'assertion failed'); }
  function same(a, b, m) {
    var x = JSON.stringify(a);
    var y = JSON.stringify(b);
    if (x !== y) throw A((m ? m + ': ' : '') + 'got ' + x + ', want ' + y);
  }
  function ctorName(C) { return C.name || String(C).replace(/^function\s*([\w$]*)[\s\S]*$/, '$1'); }
  function throws(C, fn, m) {
    var threw = false;
    var err;
    try { fn(); } catch (e) { threw = true; err = e; }
    if (!threw) throw A((m ? m + ': ' : '') + 'did not throw ' + ctorName(C));
    if (!(err instanceof C)) throw A((m ? m + ': ' : '') + 'threw ' + show(err) + ', want ' + ctorName(C));
  }
  /* promise_rejects_js: p must reject with C. The handler is attached here, in the same tick. */
  function rejects(C, p, m) {
    return p.then(
      function () { throw A((m ? m + ': ' : '') + 'resolved, want reject ' + ctorName(C)); },
      function (e) { if (!(e instanceof C)) throw A((m ? m + ': ' : '') + 'rejected with ' + show(e) + ', want ' + ctorName(C)); }
    );
  }
  function rejectsName(name, p, m) {
    return p.then(
      function () { throw A((m ? m + ': ' : '') + 'resolved, want reject ' + name); },
      function (e) { if (!e || e.name !== name) throw A((m ? m + ': ' : '') + 'rejected with ' + show(e) + ', want ' + name); }
    );
  }
  function rejectsExactly(v, p, m) {
    return p.then(
      function () { throw A((m ? m + ': ' : '') + 'resolved, want reject'); },
      function (e) { if (e !== v) throw A((m ? m + ': ' : '') + 'rejected with ' + show(e) + ', want the abort reason'); }
    );
  }
  /* An iterator (spec) or an array (unfetch): either drains to an array. */
  function list(x) {
    if (x && typeof x.next === 'function') {
      var out = [];
      for (var s = x.next(); !s.done; s = x.next()) out.push(s.value);
      return out;
    }
    return Array.prototype.slice.call(x);
  }
  /* A sync check: any throw is the detail (the runner catches it). */
  function t(fn) { return function (G) { fn(G); return Promise.resolve(''); }; }
  function pass() { return Promise.resolve(''); }
  function keys(o) { var k = []; for (var n in o) k.push(n); return k; }

  /* ---- WPT resources/utils.js ---- */
  function stringToArray(str) {
    var a = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) a[i] = str.charCodeAt(i);
    return a;
  }
  function encodeUtf8(str) {
    if (window.TextEncoder) return new window.TextEncoder().encode(str);
    return stringToArray(unescape(encodeURIComponent(str)));
  }
  function bytes(buf) { return Array.prototype.slice.call(new Uint8Array(buf)); }
  function echo(G, init) {
    return G.fetch(G.base + '/fx/echo', init).then(function (r) { return r.json(); });
  }
  function hdr(e, name) { var v = e.headers[name]; return v === undefined ? null : v; }
  function readBlob(b) {
    if (typeof b.text === 'function') return b.text();
    return new Promise(function (resolve) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.readAsText(b);
    });
  }

  /* ---- members: 'Name' global, 'Name.static', 'Name#instance' ---- */
  function instance(G, name) {
    if (name === 'Headers') return new G.Headers();
    if (name === 'Request') return new G.Request('');
    if (name === 'Response') return new G.Response();
    return null;
  }
  function hasMember(G, m) {
    try {
      var hash = m.indexOf('#');
      var dot = m.indexOf('.');
      if (hash !== -1) {
        var C = G[m.slice(0, hash)];
        return typeof C === 'function' && m.slice(hash + 1) in instance(G, m.slice(0, hash));
      }
      if (dot !== -1) {
        var S = G[m.slice(0, dot)];
        return typeof S === 'function' && typeof S[m.slice(dot + 1)] === 'function';
      }
      return typeof G[m] === 'function';
    } catch (e) {
      return false;
    }
  }
  function members(wpt, names) {
    var out = [];
    for (var i = 0; i < names.length; i++) {
      var m = names[i];
      out.push({ name: m.replace('#', '.prototype.') + ' present', wpt: wpt, member: m, run: pass });
    }
    return out;
  }

  /* ====================================================================== */
  /* surface: bench/verify.js's rows (unfetch's surface + ours), as checks.  */
  /* ====================================================================== */

  function verifyRow(name, needs, fn) {
    return { name: name, wpt: null, needs: needs, run: fn };
  }
  var surface = [
    verifyRow('json', null, function (G) {
      return G.fetch(G.base + '/fx/json-small').then(function (r) { return r.json(); }).then(function (j) {
        return j.items.length === 4 && j.items[0].id === 'title-0' ? '' : 'wrong body';
      });
    }),
    verifyRow('text', null, function (G) {
      return G.fetch(G.base + '/fx/text').then(function (r) { return r.text(); }).then(function (x) { return x === 'hello fetch' ? '' : 'got ' + x; });
    }),
    verifyRow('status 404 resolves, ok false', ['server-404'], function (G) {
      return G.fetch(G.base + '/fx/status/404').then(function (r) {
        return r.status === 404 && r.ok === false ? '' : r.status + ' ok=' + r.ok;
      });
    }),
    verifyRow('statusText', null, function (G) {
      return G.fetch(G.base + '/fx/text').then(function (r) { return r.statusText === 'OK' ? '' : 'got ' + r.statusText; });
    }),
    verifyRow('post: method, headers, body', ['server-echo'], function (G) {
      return echo(G, { method: 'POST', headers: { 'X-Token': 'abc' }, body: 'payload' }).then(function (e) {
        return e.method === 'POST' && e.headers['x-token'] === 'abc' && e.body === 'payload' ? '' : JSON.stringify(e).slice(0, 120);
      });
    }),
    verifyRow('headers get/has case-insensitive', null, function (G) {
      return G.fetch(G.base + '/fx/text').then(function (r) {
        var h = r.headers;
        return h.get('Content-Type') === 'text/plain; charset=utf-8' && h.has('X-REQUEST-ID') && h.get('nope') === null && !h.has('nope') ? '' : 'get=' + h.get('Content-Type');
      });
    }),
    verifyRow('headers repeated name joined', ['server-headers'], function (G) {
      return G.fetch(G.base + '/fx/headers').then(function (r) {
        var v = r.headers.get('x-multi');
        return v === 'a, b' ? '' : 'got ' + v;
      });
    }),
    verifyRow('headers colon in value', ['server-headers'], function (G) {
      return G.fetch(G.base + '/fx/headers').then(function (r) {
        var v = r.headers.get('x-colon');
        return v === 'a:b:c' ? '' : 'got ' + v;
      });
    }),
    // unfetch's surface: arrays (ours also step with next(), as whatwg-fetch's iterators). Natives return iterators, so fail here by design.
    verifyRow('headers keys lower-case, once each (array)', ['server-headers'], function (G) {
      return G.fetch(G.base + '/fx/headers').then(function (r) {
        var k = r.headers.keys();
        if (!Array.isArray(k)) return 'keys() is an iterator, not an array';
        var seen = {};
        for (var i = 0; i < k.length; i++) {
          if (k[i] !== k[i].toLowerCase() || !k[i] || seen[k[i]]) return 'bad key ' + k[i];
          seen[k[i]] = 1;
        }
        return seen['x-multi'] && seen['content-type'] ? '' : 'missing keys: ' + k.join(',');
      });
    }),
    verifyRow('headers entries (array)', ['server-headers'], function (G) {
      return G.fetch(G.base + '/fx/headers').then(function (r) {
        var e = r.headers.entries();
        if (!Array.isArray(e)) return 'entries() is an iterator, not an array';
        for (var i = 0; i < e.length; i++) if (e[i][1] !== r.headers.get(e[i][0])) return 'mismatch ' + e[i][0];
        return e.length ? '' : 'empty';
      });
    }),
    verifyRow('clone: both readable', null, function (G) {
      return G.fetch(G.base + '/fx/text').then(function (r) {
        return r.clone().text().then(function (a) {
          return r.text().then(function (b) { return a === 'hello fetch' && b === a ? '' : a + ' / ' + b; });
        });
      });
    }),
    verifyRow('url after redirect', ['server-redirect'], function (G) {
      return G.fetch(G.base + '/fx/redirect').then(function (r) {
        var u = String(r.url);
        return u.slice(-8) === '/fx/text' ? '' : 'got ' + u;
      });
    }),
    verifyRow('bad json rejects', null, function (G) {
      return G.fetch(G.base + '/fx/text').then(function (r) { return r.json(); }).then(
        function () { return 'resolved'; },
        function (e) { return e instanceof SyntaxError ? '' : 'rejected with ' + e; }
      );
    }),
    verifyRow('network error rejects TypeError', null, function (G) {
      return G.fetch('http://127.0.0.1:1/').then(
        function () { return 'resolved'; },
        function (e) { return e instanceof TypeError ? '' : 'rejected with ' + (e && e.type ? 'event ' + e.type : e); }
      );
    }),
    verifyRow('arrayBuffer: binary bytes exact', null, function (G) {
      return G.fetch(G.base + '/fx/binary').then(function (r) {
        if (typeof r.arrayBuffer !== 'function') return 'no arrayBuffer()';
        return r.arrayBuffer().then(function (ab) {
          var u = new Uint8Array(ab);
          if (u.length !== 65536) return 'length ' + u.length;
          for (var i = 0; i < u.length; i++) if (u[i] !== i % 256) return 'byte ' + i + ' = ' + u[i];
          return '';
        });
      });
    }),
    verifyRow('arrayBuffer: utf-8 text bytes', null, function (G) {
      return G.fetch(G.base + '/fx/utf8').then(function (r) {
        if (typeof r.arrayBuffer !== 'function') return 'no arrayBuffer()';
        return r.arrayBuffer().then(function (ab) {
          var u = new Uint8Array(ab);
          var want = [104, 195, 169, 108, 108, 111, 32, 228, 184, 150, 231, 149, 140, 32, 240, 159, 152, 128];
          if (u.length !== want.length) return 'length ' + u.length;
          for (var i = 0; i < want.length; i++) if (u[i] !== want[i]) return 'byte ' + i + ' = ' + u[i];
          return '';
        });
      });
    }),
    verifyRow('blob: binary size and type', null, function (G) {
      return G.fetch(G.base + '/fx/binary').then(function (r) { return r.blob(); }).then(function (b) {
        return b.size === 65536 && b.type === 'application/octet-stream' ? '' : 'size ' + b.size + ' type ' + b.type;
      });
    }),
    verifyRow('text: utf-8 decoded', null, function (G) {
      return G.fetch(G.base + '/fx/utf8').then(function (r) { return r.text(); }).then(function (x) {
        return x === 'héllo 世界 😀' ? '' : 'got ' + x;
      });
    }),
    verifyRow('response.headers instanceof Headers', null, function (G) {
      return G.fetch(G.base + '/fx/text').then(function (r) {
        return typeof G.Headers === 'function' && r.headers instanceof G.Headers ? '' : 'not a Headers';
      });
    }),
    verifyRow('fetch(new Request(url, init))', ['server-echo'], function (G) {
      return G.fetch(new G.Request(G.base + '/fx/echo', { method: 'POST', headers: { 'X-Token': 'abc' }, body: 'payload' }))
        .then(function (r) { return r.json(); })
        .then(function (e) {
          return e.method === 'POST' && e.headers['x-token'] === 'abc' && e.body === 'payload' ? '' : JSON.stringify(e).slice(0, 120);
        });
    })
  ];

  /* ====================================================================== */
  /* headers: the Headers class                                              */
  /* ====================================================================== */

  var headerDict = { name1: 'value1', name2: 'value2', name3: 'value3', name4: null, name5: undefined, name6: 1, 'Content-Type': 'value4' };
  function headerSeq() {
    var s = [];
    for (var n in headerDict) s.push([n, headerDict[n]]);
    return s;
  }
  function checkDict(h) {
    for (var n in headerDict) eq(h.get(n), String(headerDict[n]), 'name: ' + n);
  }
  var headerEntriesDict = { name1: 'value1', Name2: 'value2', name: 'value3', 'content-Type': 'value4', 'Content-Typ': 'value5', 'Content-Types': 'value6' };
  var sortedHeaderDict = {};
  var sortedHeaderKeys = keys(headerEntriesDict).map(function (k) {
    sortedHeaderDict[k.toLowerCase()] = headerEntriesDict[k];
    return k.toLowerCase();
  }).sort();

  var headerDictCase = { UPPERCASE: 'value1', lowercase: 'value2', mixedCase: 'value3', 'Content-TYPE': 'value4' };
  function checkHeadersCase(name, h) {
    var v = headerDictCase[name];
    eq(h.get(name), v, 'name ' + name);
    eq(h.get(name.toLowerCase()), v, 'name ' + name.toLowerCase());
    eq(h.get(name.toUpperCase()), v, 'name ' + name.toUpperCase());
  }

  var headerSeqCombine = [['single', 'singleValue'], ['double', 'doubleValue1'], ['double', 'doubleValue2'],
    ['triple', 'tripleValue1'], ['triple', 'tripleValue2'], ['triple', 'tripleValue3']];
  var expectedCombine = { single: 'singleValue', double: 'doubleValue1, doubleValue2', triple: 'tripleValue1, tripleValue2, tripleValue3' };

  var badNames = ['invalidĀ', {}];
  var normalize = {
    name1: [' space ', 'space'],
    name2: ['\ttab\t', 'tab'],
    name3: [' spaceAndTab\t', 'spaceAndTab'],
    name4: ['\r\n newLine', 'newLine'],
    name5: ['newLine\r\n ', 'newLine'],
    name6: ['\r\n\tnewLine', 'newLine'],
    name7: ['\t\f\tnewLine\n', '\f\tnewLine'],
    name8: ['newLine\xa0', 'newLine\xa0']
  };
  var cookieList = [['set-cookie', 'foo=bar'], ['Set-Cookie', 'fizz=buzz; domain=example.com']];
  var cookie2List = [['set-cookie2', 'foo2=bar2'], ['Set-Cookie2', 'fizz2=buzz2; domain=example2.com']];

  var B = 'headers/headers-basic.any.js';
  var CS = 'headers/headers-casing.any.js';
  var CB = 'headers/headers-combine.any.js';
  var ER = 'headers/headers-errors.any.js';
  var NO = 'headers/headers-normalize.any.js';
  var RC = 'headers/headers-record.any.js';
  var SC = 'headers/header-setcookie.any.js';

  var headers = members(null, ['Headers', 'Headers#append', 'Headers#delete', 'Headers#get', 'Headers#getSetCookie',
    'Headers#has', 'Headers#set', 'Headers#forEach', 'Headers#keys', 'Headers#values', 'Headers#entries']).concat([
    { name: 'Create headers from no parameter', wpt: B, run: t(function (G) { new G.Headers(); }) },
    { name: 'Create headers from undefined parameter', wpt: B, run: t(function (G) { new G.Headers(undefined); }) },
    { name: 'Create headers from empty object', wpt: B, run: t(function (G) { new G.Headers({}); }) },
    { name: 'Create headers with null should throw', wpt: B, run: t(function (G) { throws(TypeError, function () { new G.Headers(null); }); }) },
    { name: 'Create headers with 1 should throw', wpt: B, run: t(function (G) { throws(TypeError, function () { new G.Headers(1); }); }) },
    { name: 'Create headers with sequence', wpt: B, run: t(function (G) {
      var h = new G.Headers(headerSeq());
      checkDict(h);
      eq(h.get('length'), null, 'init should be treated as a sequence, not as a dictionary');
    }) },
    { name: 'Create headers with record', wpt: B, run: t(function (G) { checkDict(new G.Headers(headerDict)); }) },
    { name: 'Create headers with existing headers', wpt: B, run: t(function (G) { checkDict(new G.Headers(new G.Headers(headerDict))); }) },
    { name: 'Check append method', wpt: B, run: t(function (G) {
      var h = new G.Headers();
      for (var n in headerDict) { h.append(n, headerDict[n]); eq(h.get(n), String(headerDict[n]), 'name: ' + n); }
    }) },
    { name: 'Check set method', wpt: B, run: t(function (G) {
      var h = new G.Headers();
      for (var n in headerDict) { h.set(n, headerDict[n]); eq(h.get(n), String(headerDict[n]), 'name: ' + n); }
    }) },
    { name: 'Check has method', wpt: B, run: t(function (G) {
      var h = new G.Headers(headerDict);
      for (var n in headerDict) ok(h.has(n), 'headers has name ' + n);
      ok(!h.has('nameNotInHeaders'), 'headers do not have header: nameNotInHeaders');
    }) },
    { name: 'Check delete method', wpt: B, run: t(function (G) {
      var h = new G.Headers(headerDict);
      for (var n in headerDict) {
        ok(h.has(n), 'headers have a header: ' + n);
        h['delete'](n);
        ok(!h.has(n), 'headers do not have anymore a header: ' + n);
      }
    }) },
    { name: 'Check get method', wpt: B, run: t(function (G) {
      var h = new G.Headers(headerDict);
      checkDict(h);
      eq(h.get('nameNotInHeaders'), null, 'header: nameNotInHeaders has no value');
    }) },
    { name: 'Check keys method', wpt: B, run: t(function (G) {
      same(list(new G.Headers(headerEntriesDict).keys()), sortedHeaderKeys);
    }) },
    { name: 'Check values method', wpt: B, run: t(function (G) {
      same(list(new G.Headers(headerEntriesDict).values()), sortedHeaderKeys.map(function (k) { return sortedHeaderDict[k]; }));
    }) },
    { name: 'Check entries method', wpt: B, run: t(function (G) {
      same(list(new G.Headers(headerEntriesDict).entries()), sortedHeaderKeys.map(function (k) { return [k, sortedHeaderDict[k]]; }));
    }) },
    { name: 'Check forEach method', wpt: B, run: t(function (G) {
      var h = new G.Headers(headerEntriesDict);
      var i = 0;
      h.forEach(function (value, key, container) {
        eq(container, h, 'container');
        ok(i < sortedHeaderKeys.length, 'too many entries');
        eq(key, sortedHeaderKeys[i], 'key ' + i);
        eq(value, sortedHeaderDict[sortedHeaderKeys[i]], 'value ' + i);
        i++;
      });
      eq(i, sortedHeaderKeys.length, 'entries visited');
    }) },

    { name: 'Create headers, names use characters with different case', wpt: CS, run: t(function (G) {
      var h = new G.Headers(headerDictCase);
      for (var n in headerDictCase) checkHeadersCase(n, h);
    }) },
    { name: 'Check append method, names use characters with different case', wpt: CS, run: t(function (G) {
      var h = new G.Headers();
      for (var n in headerDictCase) { h.append(n, headerDictCase[n]); checkHeadersCase(n, h); }
    }) },
    { name: 'Check set method, names use characters with different case', wpt: CS, run: t(function (G) {
      var h = new G.Headers();
      for (var n in headerDictCase) { h.set(n, headerDictCase[n]); checkHeadersCase(n, h); }
    }) },
    { name: 'Check delete method, names use characters with different case', wpt: CS, run: t(function (G) {
      var h = new G.Headers();
      var n;
      for (n in headerDictCase) h.set(n, headerDictCase[n]);
      for (n in headerDictCase) h['delete'](n.toLowerCase());
      for (n in headerDictCase) ok(!h.has(n), 'header ' + n + ' should have been deleted');
    }) },

    { name: 'Create headers using same name for different values', wpt: CB, run: t(function (G) {
      var h = new G.Headers(headerSeqCombine);
      for (var n in expectedCombine) eq(h.get(n), expectedCombine[n], n);
    }) },
    { name: 'Check delete and has methods when using same name for different values', wpt: CB, run: t(function (G) {
      var h = new G.Headers(headerSeqCombine);
      for (var n in expectedCombine) {
        ok(h.has(n), 'name: ' + n + ' has value(s)');
        h['delete'](n);
        ok(!h.has(n), 'name: ' + n + ' has no value(s) anymore');
      }
    }) },
    { name: 'Check set methods when called with already used name', wpt: CB, run: t(function (G) {
      var h = new G.Headers(headerSeqCombine);
      for (var n in expectedCombine) { h.set(n, 'newSingleValue'); eq(h.get(n), 'newSingleValue', n); }
    }) },
    { name: 'Check append methods when called with already used name', wpt: CB, run: t(function (G) {
      var h = new G.Headers(headerSeqCombine);
      for (var n in expectedCombine) {
        var v = h.get(n);
        h.append(n, 'newSingleValue');
        eq(h.get(n), v + ', newSingleValue', n);
      }
    }) },
    { name: 'Iterate combined values', wpt: CB, run: t(function (G) {
      same(list(new G.Headers([['1', 'a'], ['1', 'b']]).entries()), [['1', 'a, b']]);
    }) },
    { name: 'Iterate combined values in sorted order', wpt: CB, run: t(function (G) {
      same(list(new G.Headers([['2', 'a'], ['1', 'b'], ['2', 'b']]).entries()), [['1', 'b'], ['2', 'a, b']]);
    }) },

    { name: 'Create headers giving an array having one string as init argument', wpt: ER, run: t(function (G) {
      throws(TypeError, function () { new G.Headers([['name']]); });
    }) },
    { name: 'Create headers giving an array having three strings as init argument', wpt: ER, run: t(function (G) {
      throws(TypeError, function () { new G.Headers([['invalid', 'invalidValue1', 'invalidValue2']]); });
    }) },
    { name: 'Create headers giving bad header name as init argument', wpt: ER, run: t(function (G) {
      throws(TypeError, function () { new G.Headers([['invalidĀ', 'Value1']]); });
    }) },
    { name: 'Create headers giving bad header value as init argument', wpt: ER, run: t(function (G) {
      throws(TypeError, function () { new G.Headers([['name', 'invalidValueĀ']]); });
    }) },
    { name: 'Check headers get/delete/has/set with an invalid name (invalidĀ, {})', wpt: ER, run: t(function (G) {
      for (var i = 0; i < badNames.length; i++) {
        var n = badNames[i];
        var h = new G.Headers();
        throws(TypeError, function () { h.get(n); }, 'get ' + n);
        throws(TypeError, function () { h['delete'](n); }, 'delete ' + n);
        throws(TypeError, function () { h.has(n); }, 'has ' + n);
        throws(TypeError, function () { h.set(n, 'Value1'); }, 'set ' + n);
      }
    }) },
    { name: 'Check headers append with an invalid name', wpt: ER, run: t(function (G) {
      throws(TypeError, function () { new G.Headers().append('invalidĀ', 'Value1'); });
    }) },
    { name: 'Check headers set/append with an invalid value invalidĀ', wpt: ER, run: t(function (G) {
      throws(TypeError, function () { new G.Headers().set('name', 'invalidĀ'); }, 'set');
      throws(TypeError, function () { new G.Headers().append('name', 'invalidĀ'); }, 'append');
    }) },
    { name: 'Headers forEach throws if argument is not callable', wpt: ER, run: t(function (G) {
      var h = new G.Headers([['name', 'value']]);
      throws(TypeError, function () { h.forEach(); }, 'forEach()');
      throws(TypeError, function () { h.forEach(undefined); }, 'forEach(undefined)');
      throws(TypeError, function () { h.forEach(1); }, 'forEach(1)');
    }) },
    { name: 'Headers forEach loop should stop if callback is throwing exception', wpt: ER, run: t(function (G) {
      var h = new G.Headers([['name1', 'value1'], ['name2', 'value2'], ['name3', 'value3']]);
      var counter = 0;
      try {
        h.forEach(function (value, name) { counter++; if (name == 'name2') throw 'error'; });
      } catch (e) {
        eq(counter, 2, 'counter');
        eq(e, 'error', 'exception');
        return;
      }
      throw A('forEach did not rethrow');
    }) },

    { name: 'Create headers with not normalized values', wpt: NO, run: t(function (G) {
      var init = {};
      var n;
      for (n in normalize) init[n] = normalize[n][0];
      var h = new G.Headers(init);
      for (n in normalize) eq(h.get(n), normalize[n][1], n);
    }) },
    { name: 'Check append method with not normalized values', wpt: NO, run: t(function (G) {
      var h = new G.Headers();
      for (var n in normalize) { h.append(n, normalize[n][0]); eq(h.get(n), normalize[n][1], n); }
    }) },
    { name: 'Check set method with not normalized values', wpt: NO, run: t(function (G) {
      var h = new G.Headers();
      for (var n in normalize) { h.set(n, normalize[n][0]); eq(h.get(n), normalize[n][1], n); }
    }) },

    { name: 'Passing nothing / undefined to Headers constructor', wpt: RC, run: t(function (G) {
      eq(list(new G.Headers().entries()).length, 0, 'nothing');
      eq(list(new G.Headers(undefined).entries()).length, 0, 'undefined');
    }) },
    { name: 'Passing null to Headers constructor', wpt: RC, run: t(function (G) {
      throws(TypeError, function () { new G.Headers(null); });
    }) },
    // Proxy operation-order logs not ported (no Proxy on the floor); the results are.
    { name: 'Basic operation with one property and a proto', wpt: RC, run: t(function (G) {
      var rec = Object.create({ c: 'd' }, { a: { value: 'b', enumerable: true } });
      var h = new G.Headers(rec);
      eq(list(h.entries()).length, 1, 'length');
      same(list(h.keys()), ['a']);
      ok(h.has('a'), 'has a');
      eq(h.get('a'), 'b');
    }) },
    { name: 'Correct operation ordering with two properties', wpt: RC, run: t(function (G) {
      var h = new G.Headers({ a: 'b', c: 'd' });
      same(list(h.keys()), ['a', 'c']);
      eq(h.get('a'), 'b');
      eq(h.get('c'), 'd');
    }) },
    { name: 'Two properties one of which has an invalid name / value throw', wpt: RC, run: t(function (G) {
      throws(TypeError, function () { new G.Headers({ a: 'b', '￿': 'd' }); }, 'invalid name');
      throws(TypeError, function () { new G.Headers({ a: '￿', c: 'd' }); }, 'invalid value');
    }) },
    { name: 'Correct operation ordering with non-enumerable properties', wpt: RC, run: t(function (G) {
      var rec = {};
      Object.defineProperty(rec, 'a', { value: 'b', enumerable: false });
      Object.defineProperty(rec, 'c', { value: 'd', enumerable: true });
      Object.defineProperty(rec, 'e', { value: 'f', enumerable: false });
      var h = new G.Headers(rec);
      same(list(h.keys()), ['c']);
      eq(h.get('c'), 'd');
    }) },
    { name: 'Record values are converted with toString', wpt: RC, run: t(function (G) {
      var h = new G.Headers({ a: { toString: function () { return 'b'; } }, c: { toString: function () { return 'd'; } } });
      same(list(h.keys()), ['a', 'c']);
      eq(h.get('a'), 'b');
      eq(h.get('c'), 'd');
    }) },

    { name: 'Headers.prototype.get combines set-cookie headers in order', wpt: SC, run: t(function (G) {
      eq(new G.Headers(cookieList).get('set-cookie'), 'foo=bar, fizz=buzz; domain=example.com');
    }) },
    { name: 'Headers iterator does not combine set-cookie headers', wpt: SC, run: t(function (G) {
      same(list(new G.Headers(cookieList).entries()), [['set-cookie', 'foo=bar'], ['set-cookie', 'fizz=buzz; domain=example.com']]);
    }) },
    { name: 'Headers iterator does not special case set-cookie2 headers', wpt: SC, run: t(function (G) {
      same(list(new G.Headers(cookie2List).entries()), [['set-cookie2', 'foo2=bar2, fizz2=buzz2; domain=example2.com']]);
    }) },
    { name: 'Headers iterator preserves per header ordering, but sorts keys alphabetically', wpt: SC, run: t(function (G) {
      var h = new G.Headers([['xylophone-header', '1'], ['best-header', '2'], ['set-cookie', '3'], ['a-cool-header', '4'],
        ['set-cookie', '5'], ['a-cool-header', '6'], ['best-header', '7']]);
      same(list(h.entries()), [['a-cool-header', '4, 6'], ['best-header', '2, 7'], ['set-cookie', '3'], ['set-cookie', '5'], ['xylophone-header', '1']]);
    }) },
    { name: 'Headers.prototype.has works for set-cookie', wpt: SC, run: t(function (G) {
      ok(new G.Headers(cookieList).has('sEt-cOoKiE'), 'has');
    }) },
    { name: 'Headers.prototype.append works for set-cookie', wpt: SC, run: t(function (G) {
      var h = new G.Headers(cookie2List);
      h.append('set-Cookie', 'foo=bar');
      h.append('sEt-cOoKiE', 'fizz=buzz');
      same(list(h.entries()), [['set-cookie', 'foo=bar'], ['set-cookie', 'fizz=buzz'], ['set-cookie2', 'foo2=bar2, fizz2=buzz2; domain=example2.com']]);
    }) },
    { name: 'Headers.prototype.set works for set-cookie', wpt: SC, run: t(function (G) {
      var h = new G.Headers(cookieList);
      h.set('set-cookie', 'foo2=bar2');
      same(list(h.entries()), [['set-cookie', 'foo2=bar2']]);
    }) },
    { name: 'Headers.prototype.delete works for set-cookie', wpt: SC, run: t(function (G) {
      var h = new G.Headers(cookieList);
      h['delete']('set-Cookie');
      same(list(h.entries()), []);
    }) },
    { name: 'Headers.prototype.getSetCookie (none, one, record, multiple, empty, equal, set-cookie2, ordering)', wpt: SC, member: 'Headers#getSetCookie', run: t(function (G) {
      same(new G.Headers().getSetCookie(), [], 'no headers');
      same(new G.Headers([cookieList[0]]).getSetCookie(), ['foo=bar'], 'one header');
      same(new G.Headers({ 'Set-Cookie': 'foo=bar' }).getSetCookie(), ['foo=bar'], 'from an object');
      same(new G.Headers(cookieList).getSetCookie(), ['foo=bar', 'fizz=buzz; domain=example.com'], 'multiple');
      same(new G.Headers([['set-cookie', '']]).getSetCookie(), [''], 'empty header');
      same(new G.Headers([['set-cookie', 'x'], ['set-cookie', 'x']]).getSetCookie(), ['x', 'x'], 'two equal');
      same(new G.Headers([['set-cookie2', 'x'], ['set-cookie', 'y'], ['set-cookie2', 'z']]).getSetCookie(), ['y'], 'ignores set-cookie2');
      same(new G.Headers([['set-cookie', 'z=z'], ['set-cookie', 'a=a'], ['set-cookie', 'n=n']]).getSetCookie(), ['z=z', 'a=a', 'n=n'], 'ordering');
    }) },
    { name: 'Adding Set-Cookie headers normalizes their value', wpt: SC, run: t(function (G) {
      var h = new G.Headers({ 'Set-Cookie': '  a=b\n' });
      h.append('set-cookie', '\n\rc=d  ');
      same(list(h.entries()), [['set-cookie', 'a=b'], ['set-cookie', 'c=d']]);
      h.set('set-cookie', '\te=f ');
      same(list(h.entries()), [['set-cookie', 'e=f']]);
    }) },
    { name: 'Adding invalid Set-Cookie headers throws', wpt: SC, run: t(function (G) {
      throws(TypeError, function () { new G.Headers({ 'set-cookie': '\0' }); }, 'record \\0');
      var h = new G.Headers();
      throws(TypeError, function () { h.append('Set-Cookie', 'a\nb'); }, 'append \\n');
      throws(TypeError, function () { h.set('Set-Cookie', 'a\rb'); }, 'set \\r');
    }) },
    { name: 'Set-Cookie is a forbidden response header', wpt: SC, member: 'Headers#getSetCookie', run: t(function (G) {
      var r = new G.Response();
      r.headers.append('Set-Cookie', 'foo=bar');
      same(r.headers.getSetCookie(), []);
      r.headers.append('sEt-cOokIe', 'bar=baz');
      same(r.headers.getSetCookie(), []);
    }) },
    { name: 'Ensure response headers are immutable', wpt: 'response/response-headers-guard.any.js', run: function (G) {
      return G.fetch(G.base + '/fx/json-small').then(function (r) {
        throws(TypeError, function () { r.headers.append('name', 'value'); });
        ne(r.headers.get('name'), 'value', 'response headers should be immutable');
        return '';
      });
    } }
  ]);

  /* ====================================================================== */
  /* body: the Body mixin                                                    */
  /* ====================================================================== */

  var CE = 'response/response-consume-empty.any.js';
  var RQE = 'request/request-consume-empty.any.js';
  var U8 = 'basic/text-utf8.any.js';
  var utf8Decoded = '三村かな子';
  var textCases = [
    ['UTF-8 with BOM', '\xef\xbb\xbf\xe4\xb8\x89\xe6\x9d\x91\xe3\x81\x8b\xe3\x81\xaa\xe5\xad\x90', utf8Decoded],
    ['UTF-8 without BOM', '\xe4\xb8\x89\xe6\x9d\x91\xe3\x81\x8b\xe3\x81\xaa\xe5\xad\x90', utf8Decoded],
    ['UTF-16BE with BOM decoded as UTF-8', '\xfe\xff\x4e\x09\x67\x51\x30\x4b\x30\x6a\x5b\x50', '��N\tgQ0K0j[P'],
    ['UTF-16LE with BOM decoded as UTF-8', '\xff\xfe\x09\x4e\x51\x67\x4b\x30\x6a\x30\x50\x5b', '��\tNQgK0j0P['],
    ['UTF-16 without BOM decoded as UTF-8', '\xe6\x00\xf8\x00\xe5\x00\x0a\x00\xc6\x30\xb9\x30\xc8\x30\x0a\x00',
      '�\u0000�\u0000�\u0000\u000a\u0000�0�0�0\u000a\u0000']
  ];

  /* Consume-empty, for Request (POST, no body) or Response (undefined body). */
  function consumeEmpty(kind, wpt, what, headersInit, check) {
    return { name: 'Consume ' + kind.toLowerCase() + "'s body as " + what, wpt: wpt, member: kind + '#bodyUsed', run: function (G) {
      var o = kind === 'Request' ? new G.Request('', { method: 'POST', headers: headersInit || [] }) : new G.Response(undefined, { headers: headersInit || [] });
      eq(o.bodyUsed, false, 'bodyUsed at init');
      return check(G, o);
    } };
  }
  function emptyText(G, o) { return o.text().then(function (x) { eq(x, '', 'text'); eq(o.bodyUsed, false, 'bodyUsed'); return ''; }); }
  function emptyBlob(G, o) {
    return o.blob().then(readBlob).then(function (x) { eq(x, '', 'blob text'); eq(o.bodyUsed, false, 'bodyUsed'); return ''; });
  }
  function emptyBuf(G, o) { return o.arrayBuffer().then(function (b) { eq(b.byteLength, 0, 'byteLength'); eq(o.bodyUsed, false, 'bodyUsed'); return ''; }); }
  function emptyJson(G, o) {
    return o.json().then(function () { throw A('JSON parsing should fail'); }, function () { eq(o.bodyUsed, false, 'bodyUsed'); return ''; });
  }
  function consumeEmptyBody(kind, wpt, label, make, asText) {
    return { name: 'Consume empty ' + label + ' ' + kind.toLowerCase() + ' body as ' + (asText ? 'text' : 'arrayBuffer'), wpt: wpt, member: kind + '#bodyUsed', run: function (G) {
      var body = make();
      var o = kind === 'Request' ? new G.Request('', { method: 'POST', body: body }) : new G.Response(body);
      eq(o.bodyUsed, false, 'bodyUsed is false at init');
      return (asText ? o.text() : o.arrayBuffer()).then(function (v) {
        eq(asText ? v.length : v.byteLength, 0, 'Resolved value should be empty');
        eq(o.bodyUsed, true, 'bodyUsed is true after being consumed');
        return '';
      });
    } };
  }
  function emptyBlobBody() { return new Blob([], { type: 'text/plain' }); }
  function emptyString() { return ''; }

  var body = members(null, ['Response#body', 'Response#bodyUsed', 'Response#arrayBuffer', 'Response#blob', 'Response#bytes',
    'Response#formData', 'Response#json', 'Response#text', 'Request#body', 'Request#bodyUsed', 'Request#arrayBuffer',
    'Request#blob', 'Request#bytes', 'Request#formData', 'Request#json', 'Request#text']).concat([
    consumeEmpty('Response', CE, 'text', null, emptyText),
    consumeEmpty('Response', CE, 'blob', null, emptyBlob),
    consumeEmpty('Response', CE, 'arrayBuffer', null, emptyBuf),
    consumeEmpty('Response', CE, 'json (error case)', null, emptyJson),
    consumeEmptyBody('Response', CE, 'blob', emptyBlobBody, false),
    consumeEmptyBody('Response', CE, 'text', emptyString, false),
    consumeEmptyBody('Response', CE, 'blob', emptyBlobBody, true),
    consumeEmptyBody('Response', CE, 'text', emptyString, true),
    consumeEmptyBody('Response', CE, 'ArrayBuffer', function () { return new ArrayBuffer(0); }, true),
    consumeEmpty('Request', RQE, 'text', null, emptyText),
    consumeEmpty('Request', RQE, 'arrayBuffer', null, emptyBuf),
    consumeEmpty('Request', RQE, 'json (error case)', null, emptyJson),
    consumeEmptyBody('Request', RQE, 'text', emptyString, true),
    consumeEmptyBody('Request', RQE, 'text', emptyString, false)
  ]);
  textCases.forEach(function (c) {
    body.push({ name: c[0] + ' with Response.text()', wpt: U8, run: function (G) {
      return new G.Response(stringToArray(c[1]).buffer).text().then(function (v) { eq(v, c[2], 'Response.text() should decode data as UTF-8'); return ''; });
    } });
    body.push({ name: c[0] + ' (Response object)', wpt: U8, run: function (G) {
      return new G.Response(c[1]).arrayBuffer().then(function (b) {
        same(bytes(b), Array.prototype.slice.call(encodeUtf8(c[1])), 'Response.arrayBuffer() should contain data encoded as UTF-8');
        return '';
      });
    } });
    body.push({ name: c[0] + ' with Request.text()', wpt: U8, member: 'Request#text', run: function (G) {
      return new G.Request('', { method: 'POST', body: stringToArray(c[1]).buffer }).text().then(function (v) { eq(v, c[2], 'Request.text() should decode data as UTF-8'); return ''; });
    } });
  });

  /* ====================================================================== */
  /* request: the Request class                                              */
  /* ====================================================================== */

  var RS = 'request/request-structure.any.js';
  var RI1 = 'request/request-init-001.sub.html';
  var RH = 'request/request-headers.any.js';
  var RE = 'request/request-error.any.js';

  // request-structure.any.js: attribute -> [default, new value]; default undefined = only "not the new value".
  var reqAttrs = [
    ['method', 'GET', 'POST'], ['url', undefined, 'http://url.test'], ['headers'], ['destination', '', 'worker'],
    ['referrer', 'about:client', 'http://url.test'], ['referrerPolicy', '', 'unsafe-url'], ['mode', 'cors', 'navigate'],
    ['credentials', 'same-origin', 'cors'], ['cache', 'default', 'reload'], ['redirect', 'follow', 'manual'],
    ['integrity', undefined, 'CannotWriteIntegrity'], ['isReloadNavigation', false, true], ['isHistoryNavigation', false, true],
    ['duplex', 'half', 'full'], ['bodyUsed', false, true]
  ];
  // request-init-001.sub.html: attribute -> [given values], [expected values] (referrer filled in at run time).
  var reqInits = {
    method: [['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'get', 'head', 'post', 'put', 'delete', 'options',
      'Get', 'hEad', 'poSt', 'Put', 'deleTe', 'optionS', 'PATCH', 'patch', 'patCh'],
    ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS',
      'GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH', 'patch', 'patCh']],
    referrerPolicy: [['', 'no-referrer', 'no-referrer-when-downgrade', 'origin', 'origin-when-cross-origin', 'unsafe-url',
      'same-origin', 'strict-origin', 'strict-origin-when-cross-origin']],
    mode: [['same-origin', 'no-cors', 'cors']],
    credentials: [['omit', 'same-origin', 'include']],
    cache: [['default', 'no-store', 'reload', 'no-cache', 'force-cache']],
    redirect: [['follow', 'error', 'manual']],
    integrity: [['', 'AZERTYUIOP1234567890']]
  };
  var validRequestHeaders = [['Content-Type', 'OK'], ['Potato', 'OK'], ['proxy', 'OK'], ['proxya', 'OK'], ['sec', 'OK'],
    ['secb', 'OK'], ['Set-Cookie2', 'OK'], ['User-Agent', 'OK']];
  var invalidRequestHeaders = ['Accept-Charset', 'accept-charset', 'ACCEPT-ENCODING', 'Accept-Encoding',
    'Access-Control-Request-Headers', 'Access-Control-Request-Method', 'Connection', 'Content-Length', 'Cookie', 'Cookie2',
    'Date', 'DNT', 'Expect', 'Host', 'Keep-Alive', 'Origin', 'Referer', 'Set-Cookie', 'TE', 'Trailer', 'Transfer-Encoding',
    'Upgrade', 'Via', 'Proxy-', 'proxy-a', 'Sec-', 'sec-b'];
  var validNoCors = [['Accept', 'OK'], ['Accept-Language', 'OK'], ['content-language', 'OK'],
    ['content-type', 'application/x-www-form-urlencoded'], ['content-type', 'application/x-www-form-urlencoded;charset=UTF-8'],
    ['content-type', 'multipart/form-data'], ['content-type', 'multipart/form-data;charset=UTF-8'],
    ['content-TYPE', 'text/plain'], ['CONTENT-type', 'text/plain;charset=UTF-8']];
  var invalidNoCors = [['Content-Type', 'KO'], ['Potato', 'KO'], ['proxy', 'KO'], ['proxya', 'KO'], ['sec', 'KO'], ['secb', 'KO'], ['Empty-Value', '']];
  // request-error.js badRequestArgTests
  var badRequestArgs = [
    ['RequestInit\'s window is not null', '', { window: 'http://test.url' }],
    ['Input URL is not valid', 'http://:not a valid URL'],
    ['Input URL has credentials', 'http://user:pass@test.url'],
    ['RequestInit\'s mode is navigate', '', { mode: 'navigate' }],
    ['RequestInit\'s referrer is invalid', '', { referrer: 'http://:not a valid URL' }],
    ['RequestInit\'s method is invalid', '', { method: 'IN VALID' }],
    ['RequestInit\'s method is forbidden', '', { method: 'TRACE' }],
    ['RequestInit\'s mode is no-cors and method is not simple', '', { mode: 'no-cors', method: 'PUT' }],
    ['RequestInit\'s cache mode is only-if-cached and mode is not same-origin', '', { mode: 'cors', cache: 'only-if-cached' }],
    ['Request with cache mode: only-if-cached and fetch mode cors', 'test', { cache: 'only-if-cached', mode: 'cors' }],
    ['Request with cache mode: only-if-cached and fetch mode no-cors', 'test', { cache: 'only-if-cached', mode: 'no-cors' }],
    ['Bad referrerPolicy init parameter value', '', { referrerPolicy: 'BAD' }],
    ['Bad mode init parameter value', '', { mode: 'BAD' }],
    ['Bad credentials init parameter value', '', { credentials: 'BAD' }],
    ['Bad cache init parameter value', '', { cache: 'BAD' }],
    ['Bad redirect init parameter value', '', { redirect: 'BAD' }]
  ];

  var request = members(null, ['Request', 'Request#clone', 'Request#keepalive']);
  reqAttrs.forEach(function (a) {
    var name = a[0];
    request.push({ name: 'Check ' + name + ' attribute', wpt: RS, member: 'Request#' + name, run: t(function (G) {
      var r = new G.Request('');
      if (name === 'headers') {
        r.headers = new G.Headers({ name: 'value' });
        ok(!r.headers.has('name'), 'Headers attribute is read only');
        return;
      }
      r[name] = a[2];
      if (a[1] === undefined) ne(r[name], a[2], 'Attribute ' + name + ' is read only');
      else eq(r[name], a[1], 'Attribute ' + name + ' is read only. Default value is ' + a[1]);
    }) });
  });
  keys(reqInits).forEach(function (attr) {
    var given = reqInits[attr][0];
    var want = reqInits[attr][1] || given;
    request.push({ name: 'Check ' + attr + ' init values (' + given.join(', ') + ') and associated getter', wpt: RI1, member: 'Request#' + attr, run: t(function (G) {
      for (var i = 0; i < given.length; i++) {
        var init = {};
        init[attr] = given[i];
        eq(new G.Request('', init)[attr], want[i], attr + ' ' + JSON.stringify(given[i]));
      }
    }) });
  });
  request.push(
    { name: 'Check referrer init values and associated getter', wpt: RI1, member: 'Request#referrer', run: t(function (G) {
      var o = location.protocol + '//' + location.host;
      var given = ['/relative/ressource', o + '/relative/ressource?query=true#fragment', o + '/', 'http://test.url', 'about:client', ''];
      var want = [o + '/relative/ressource', o + '/relative/ressource?query=true#fragment', o + '/', 'about:client', 'about:client', ''];
      for (var i = 0; i < given.length; i++) eq(new G.Request('', { referrer: given[i] }).referrer, want[i], 'referrer ' + given[i]);
    }) },
    { name: 'Adding valid request headers', wpt: RH, run: t(function (G) {
      validRequestHeaders.forEach(function (h) {
        var r = new G.Request('');
        r.headers.set(h[0], h[1]);
        eq(r.headers.get(h[0]), h[1], h[0]);
      });
    }) },
    { name: 'Adding invalid (forbidden) request headers', wpt: RH, run: t(function (G) {
      var kept = [];
      invalidRequestHeaders.forEach(function (n) {
        var r = new G.Request('');
        r.headers.set(n, 'KO');
        if (r.headers.get(n) !== null) kept.push(n);
      });
      if (kept.length) throw A('kept: ' + kept.join(', '));
    }) },
    { name: 'Adding valid no-cors request headers', wpt: RH, run: t(function (G) {
      validNoCors.forEach(function (h) {
        var r = new G.Request('', { mode: 'no-cors' });
        r.headers.set(h[0], h[1]);
        eq(r.headers.get(h[0]), h[1], h[0] + ': ' + h[1]);
      });
    }) },
    { name: 'Adding invalid no-cors request headers', wpt: RH, run: t(function (G) {
      var kept = [];
      invalidNoCors.forEach(function (h) {
        var r = new G.Request('', { mode: 'no-cors' });
        r.headers.set(h[0], h[1]);
        if (r.headers.get(h[0]) !== null) kept.push(h[0] + ': ' + h[1]);
      });
      if (kept.length) throw A('kept: ' + kept.join(', '));
    }) },
    { name: 'Check that request constructor is filtering headers provided as init parameter', wpt: RH, run: t(function (G) {
      eq(new G.Request('', { headers: new G.Headers([['Cookie2', 'potato']]) }).headers.get('Cookie2'), null);
    }) },
    { name: 'Check that no-cors request constructor is filtering headers provided as init parameter', wpt: RH, run: t(function (G) {
      eq(new G.Request('', { headers: new G.Headers([['Content-Type', 'potato']]), mode: 'no-cors' }).headers.get('Content-Type'), null);
    }) },
    { name: 'Request should get its content-type from the init request', wpt: RH, run: t(function (G) {
      var first = new G.Request('', { headers: new G.Headers([['Content-Type', 'potato']]) });
      eq(new G.Request(first).headers.get('Content-Type'), 'potato');
    }) },
    { name: 'Request should not get its content-type from the init request if init headers are provided', wpt: RH, run: t(function (G) {
      var first = new G.Request('', { headers: new G.Headers([['Content-Type', 'potato']]) });
      ok(!new G.Request(first, { headers: new G.Headers([]) }).headers.has('Content-Type'), 'has Content-Type');
    }) },
    { name: 'Request should get its content-type from the body if none is provided', wpt: RH, run: t(function (G) {
      var first = new G.Request('', { headers: new G.Headers([['Content-Type-Extra', 'potato']]), body: 'this is my plate', method: 'POST' });
      eq(new G.Request(first).headers.get('Content-Type'), 'text/plain;charset=UTF-8');
    }) },
    { name: 'Request should get its content-type from init headers if one is provided', wpt: RH, run: t(function (G) {
      var first = new G.Request('', { headers: new G.Headers([['Content-Type', 'potato']]), body: 'this is my plate', method: 'POST' });
      eq(new G.Request(first).headers.get('Content-Type'), 'potato');
    }) },
    { name: 'Testing request header creations with various objects', wpt: RH, run: t(function (G) {
      var array = [['hello', 'worldAHH']];
      var h = new G.Headers(array);
      eq(h.get('hello'), 'worldAHH', 'headers');
      eq(new G.Request('', { headers: h }).headers.get('hello'), 'worldAHH', 'from Headers');
      eq(new G.Request('', { headers: array }).headers.get('hello'), 'worldAHH', 'from array');
      eq(new G.Request('', { headers: { hello: 'worldOOH' } }).headers.get('hello'), 'worldOOH', 'from object');
    }) },
    { name: 'Testing empty Request Content-Type header', wpt: RH, member: 'Request#blob', run: function (G) {
      return new G.Request('', { headers: [['Content-Type', '']], body: 'this is my plate', method: 'POST' }).blob().then(function (b) {
        eq(b.type, '', 'Blob type should be the empty string');
        return '';
      });
    } },
    { name: 'Test that Request.headers has the [SameObject] extended attribute', wpt: RH, run: t(function (G) {
      var r1 = new G.Request('');
      eq(r1.headers, r1.headers, 'r1');
      var r2 = new G.Request('', { headers: { 'X-Foo': 'bar' } });
      var h = r2.headers;
      r2.headers.set('X-Foo', 'quux');
      eq(h, r2.headers, 'after set');
      h.set('X-Other-Header', 'baz');
      eq(h, r2.headers, 'after set on the held object');
    }) },
    { name: 'Calling Request constructor without \'new\' must throw', wpt: RE, run: t(function (G) {
      var R = G.Request;
      throws(TypeError, function () { R('about:blank'); });
    }) },
    { name: 'Request with cache mode: only-if-cached and fetch mode: same-origin', wpt: RE, run: t(function (G) {
      new G.Request('test', { cache: 'only-if-cached', mode: 'same-origin' });
    }) },
    { name: 'Request() with a forbidden method (CONNECT, TRACE, TRACK, any case) must throw', wpt: 'request/forbidden-method.any.js', run: t(function (G) {
      ['CONNECT', 'TRACE', 'TRACK', 'connect', 'trace', 'track'].forEach(function (m) {
        throws(TypeError, function () { new G.Request('./', { method: m }); }, m);
      });
    }) },
    { name: 'Initialize Request with headers values', wpt: 'request/request-init-002.any.js', run: t(function (G) {
      var d = { name1: 'value1', name2: 'value2', name3: 'value3' };
      var r = new G.Request('', { headers: new G.Headers(d) });
      for (var n in d) eq(r.headers.get(n), d[n], n);
    }) },
    { name: 'Initialize Request\'s body with "undefined" / "null": GET allowed', wpt: 'request/request-init-002.any.js', run: t(function (G) {
      new G.Request('', { method: 'GET', body: undefined });
      new G.Request('', { method: 'GET', body: null });
    }) },
    { name: 'Initialize Request\'s body with "This is a USVString", text/plain;charset=UTF-8', wpt: 'request/request-init-002.any.js', member: 'Request#text', run: function (G) {
      var s = 'This is a USVString';
      var r = new G.Request('', { method: 'POST', body: s });
      throws(TypeError, function () { new G.Request('', { method: 'GET', body: s }); }, 'GET');
      throws(TypeError, function () { new G.Request('', { method: 'HEAD', body: s }); }, 'HEAD');
      var mime = r.headers.get('Content-Type');
      ok(mime && mime.search('text/plain;charset=UTF-8') > -1, 'Content-Type header should be "text/plain;charset=UTF-8", not "' + mime + '"');
      return r.text().then(function (x) { ok(x.search(s) > -1, 'Retrieve and verify request body'); return ''; });
    } },
    { name: 'Default Content-Type for Request with empty / buffer source / string body', wpt: 'request/request-init-contenttype.any.js', run: t(function (G) {
      function req(b) { return new G.Request('https://example.com', { method: 'POST', body: b, duplex: 'half' }); }
      eq(req(undefined).headers.get('Content-Type'), null, 'empty body');
      eq(req(new Uint8Array(0)).headers.get('Content-Type'), null, 'buffer source body');
      eq(req('').headers.get('Content-Type'), 'text/plain;charset=UTF-8', 'string body');
    }) },
    { name: 'Can override Content-Type for Request with empty / buffer source / string body', wpt: 'request/request-init-contenttype.any.js', run: t(function (G) {
      var MIME = 'test/only; mime=type';
      function req(b) { return new G.Request('https://example.com', { method: 'POST', body: b, headers: { 'Content-Type': MIME }, duplex: 'half' }); }
      eq(req(undefined).headers.get('Content-Type'), MIME, 'empty body');
      eq(req(new Uint8Array(0)).headers.get('Content-Type'), MIME, 'buffer source body');
      eq(req('').headers.get('Content-Type'), MIME, 'string body');
    }) },
    { name: 'Check that the body of a new request can be overridden when created from an existing Request object', wpt: 'request/request-constructor-init-body-override.any.js', member: 'Request#text', run: function (G) {
      var req1 = new G.Request('https://example.com/', { body: 'req1', method: 'POST' });
      return req1.text().then(function (x) {
        eq(x, 'req1', 'first');
        return new G.Request(req1, { body: 'req2' }).text();
      }).then(function (x) { eq(x, 'req2', 'overridden'); return ''; });
    } },
    { name: 'Check that the body of a new request can be duplicated from an existing Request object', wpt: 'request/request-constructor-init-body-override.any.js', member: 'Request#text', run: function (G) {
      var req1 = new G.Request('https://example.com/', { body: 'req1', method: 'POST' });
      return new G.Request('https://example.com/', req1).text().then(function (x) { eq(x, 'req1'); return ''; });
    } }
  );

  badRequestArgs.forEach(function (b) {
    request.push({ name: b[0], wpt: RE, run: t(function (G) {
      throws(TypeError, function () { if (b.length > 2) new G.Request(b[1], b[2]); else new G.Request(b[1]); });
    }) });
  });

  /* ====================================================================== */
  /* response: the Response class                                            */
  /* ====================================================================== */

  var RI = 'response/response-init-001.any.js';
  var RI2 = 'response/response-init-002.any.js';
  var RER = 'response/response-error.any.js';
  var RCT = 'response/response-init-contenttype.any.js';
  var RCL = 'response/response-clone.any.js';
  var RSE = 'response/response-static-error.any.js';
  var RSR = 'response/response-static-redirect.any.js';
  var RSJ = 'response/response-static-json.any.js';
  var redirectUrl = 'http://test.url:1234/';
  var jsonInits = [
    [undefined, 200, '', 'application/json', {}],
    [{ status: 400 }, 400, '', 'application/json', {}],
    [{ statusText: 'foo' }, 200, 'foo', 'application/json', {}],
    [{ headers: {} }, 200, '', 'application/json', {}],
    [{ headers: { 'content-type': 'foo/bar' } }, 200, '', 'foo/bar', {}],
    [{ headers: { 'x-foo': 'bar' } }, 200, '', 'application/json', { 'x-foo': 'bar' }]
  ];
  var responseDefaults = [['type', 'default'], ['url', ''], ['ok', true], ['status', 200], ['statusText', ''], ['body', null]];

  var response = members(null, ['Response', 'Response.error', 'Response.redirect', 'Response.json', 'Response#type',
    'Response#url', 'Response#redirected', 'Response#status', 'Response#ok', 'Response#statusText', 'Response#headers',
    'Response#clone']);
  responseDefaults.forEach(function (d) {
    response.push({ name: 'Check default value for ' + d[0] + ' attribute', wpt: RI, member: 'Response#' + d[0], run: t(function (G) {
      eq(new G.Response()[d[0]], d[1], 'Expect default response.' + d[0] + ' is ' + d[1]);
    }) });
  });
  response.push(
    { name: 'Check status init values and associated getter', wpt: RI, run: t(function (G) {
      [200, 300, 400, 500, 599].forEach(function (s) {
        var r = new G.Response('', { status: s });
        eq(r.status, s, 'status');
        eq(r.ok, s >= 200 && s <= 299, 'ok for ' + s);
      });
    }) },
    { name: 'Check statusText init values and associated getter', wpt: RI, run: t(function (G) {
      ['', 'OK', 'with space', String.fromCharCode(0x80)].forEach(function (s) {
        var r = new G.Response('', { statusText: s });
        eq(r.statusText, s, 'statusText');
        eq(r.ok, true, 'ok');
      });
    }) },
    { name: 'Test that Response.headers has the [SameObject] extended attribute', wpt: RI, run: t(function (G) {
      var r1 = new G.Response('');
      eq(r1.headers, r1.headers, 'r1');
      var r2 = new G.Response('', { headers: { 'X-Foo': 'bar' } });
      var h = r2.headers;
      r2.headers.set('X-Foo', 'quux');
      eq(h, r2.headers, 'after set');
      h.set('X-Other-Header', 'baz');
      eq(h, r2.headers, 'after set on the held object');
    }) },
    { name: 'Initialize Response with headers values', wpt: RI2, run: t(function (G) {
      var d = { name1: 'value1', name2: 'value2', name3: 'value3' };
      var r = new G.Response('', { headers: new G.Headers(d) });
      for (var n in d) eq(r.headers.get(n), d[n], n);
    }) }
  );
  [
    ['application/octet-binary', function () { return new Blob(['This is a blob'], { type: 'application/octet-binary' }); }, 'This is a blob'],
    ['multipart/form-data', function () { var f = new FormData(); f.append('name', 'value'); return f; }, 'name="name"\r\n\r\nvalue'],
    ['application/x-www-form-urlencoded;charset=UTF-8', function () { return window.URLSearchParams ? new URLSearchParams('name=value') : 'URLSearchParams are not supported'; }, 'name=value'],
    ['text/plain;charset=UTF-8', function () { return 'This is a USVString'; }, 'This is a USVString']
  ].forEach(function (c) {
    response.push({ name: 'Initialize Response\'s body with ' + c[0], wpt: RI2, run: function (G) {
      var r = new G.Response(c[1]());
      var mime = r.headers.get('Content-Type');
      ok(mime && mime.search(c[0]) > -1, 'Content-Type header should be "' + c[0] + '", got ' + show(mime));
      return r.text().then(function (x) { ok(x.search(c[2]) > -1, 'Retrieve and verify response body, got ' + show(x.slice(0, 60))); return ''; });
    } });
  });
  response.push(
    { name: 'Testing empty Response Content-Type header', wpt: RI2, run: function (G) {
      return new G.Response('This is my fork', { headers: [['Content-Type', '']] }).blob().then(function (b) {
        eq(b.type, '', 'Blob type should be the empty string');
        return '';
      });
    } },
    { name: 'Testing null Response body', wpt: RI2, member: 'Response#body', run: t(function (G) {
      eq(new G.Response(null, { status: 204 }).body, null);
    }) },
    { name: 'Throws RangeError when responseInit\'s status is 0, 100, 199, 600, 1000', wpt: RER, run: t(function (G) {
      [0, 100, 199, 600, 1000].forEach(function (s) {
        throws(RangeError, function () { new G.Response('', { status: s }); }, 'status ' + s);
      });
    }) },
    { name: 'Throws TypeError when responseInit\'s statusText is \\n or Ā', wpt: RER, run: t(function (G) {
      ['\n', 'Ā'].forEach(function (s) {
        throws(TypeError, function () { new G.Response('', { statusText: s }); }, 'statusText ' + JSON.stringify(s));
      });
    }) },
    { name: 'Throws TypeError when building a response with body and a body status of 204, 205, 304', wpt: RER, run: t(function (G) {
      [204, 205, 304].forEach(function (s) {
        throws(TypeError, function () { new G.Response('body', { status: s }); }, 'status ' + s);
      });
    }) },
    { name: 'Default Content-Type for Response with empty / buffer source / string body', wpt: RCT, run: t(function (G) {
      eq(new G.Response().headers.get('Content-Type'), null, 'empty body');
      eq(new G.Response(new Uint8Array(0)).headers.get('Content-Type'), null, 'buffer source body');
      eq(new G.Response('').headers.get('Content-Type'), 'text/plain;charset=UTF-8', 'string body');
    }) },
    { name: 'Default Content-Type for Response with Blob body (no type, empty type, set type)', wpt: RCT, run: t(function (G) {
      eq(new G.Response(new Blob([])).headers.get('Content-Type'), null, 'no type set');
      eq(new G.Response(new Blob([], { type: '' })).headers.get('Content-Type'), null, 'empty type');
      eq(new G.Response(new Blob([], { type: 'a/b; c=d' })).headers.get('Content-Type'), 'a/b; c=d', 'set type');
    }) },
    { name: 'Default Content-Type for Response with URLSearchParams body', wpt: RCT, run: t(function (G) {
      eq(new G.Response(new URLSearchParams()).headers.get('Content-Type'), 'application/x-www-form-urlencoded;charset=UTF-8');
    }) },
    { name: 'Can override Content-Type for Response with empty / buffer source / string / Blob body', wpt: RCT, run: t(function (G) {
      var MIME = 'test/only; mime=type';
      function res(b) { return new G.Response(b, { headers: { 'Content-Type': MIME } }); }
      eq(res(undefined).headers.get('Content-Type'), MIME, 'empty body');
      eq(res(new Uint8Array(0)).headers.get('Content-Type'), MIME, 'buffer source body');
      eq(res('').headers.get('Content-Type'), MIME, 'string body');
      eq(res(new Blob([], { type: 'a/b; c=d' })).headers.get('Content-Type'), MIME, 'Blob body (set type)');
    }) },
    { name: 'Check Response\'s clone with default values, without body', wpt: RCL, member: 'Response#type', run: t(function (G) {
      var c = new G.Response().clone();
      var d = { type: 'default', url: '', ok: true, status: 200, statusText: '' };
      for (var n in d) eq(c[n], d[n], 'clone.' + n);
    }) },
    { name: 'Check Response\'s clone has the expected attribute values', wpt: RCL, run: t(function (G) {
      var c = new G.Response('This is response body', { status: 200, statusText: 'GOOD', headers: { name: 'value' } }).clone();
      eq(c.status, 200, 'status');
      eq(c.statusText, 'GOOD', 'statusText');
      eq(c.headers.get('name'), 'value', 'headers');
    }) },
    { name: 'Check original and cloned response\'s body after cloning (as text)', wpt: RCL, run: function (G) {
      var body = 'This is response body';
      var r = new G.Response(body, { status: 200, statusText: 'GOOD', headers: { name: 'value' } });
      var c = r.clone();
      return r.text().then(function (a) {
        eq(a, body, 'original');
        return c.text();
      }).then(function (b) { eq(b, body, 'clone'); return ''; });
    } },
    { name: 'Cannot clone a disturbed response', wpt: RCL, member: 'Response#bodyUsed', run: function (G) {
      var r = new G.Response('data');
      return r.text().then(function () {
        eq(r.bodyUsed, true, 'response is disturbed');
        throws(TypeError, function () { r.clone(); });
        return '';
      });
    } },
    { name: 'Check response returned by static method error()', wpt: RSE, member: 'Response.error', run: t(function (G) {
      var r = G.Response.error();
      eq(r.type, 'error', 'type');
      eq(r.status, 0, 'status');
      eq(r.statusText, '', 'statusText');
      eq(r.body, null, 'body');
      eq(list(r.headers.entries()).length, 0, 'Headers should be empty');
    }) },
    { name: 'the \'guard\' of the Headers instance should be immutable', wpt: RSE, member: 'Response.error', run: t(function (G) {
      var h = G.Response.error().headers;
      ok(!!h, 'headers');
      eq(typeof h.append, 'function', 'append');
      throws(TypeError, function () { h.append('name', 'value'); });
    }) },
    { name: 'Check default redirect response', wpt: RSR, member: 'Response.redirect', run: t(function (G) {
      var r = G.Response.redirect(redirectUrl);
      eq(r.type, 'default', 'type');
      eq(r.redirected, false, 'redirected');
      eq(r.ok, false, 'ok');
      eq(r.status, 302, 'Default redirect status is 302');
      eq(r.headers.get('Location'), redirectUrl, 'Location');
      eq(r.statusText, '', 'statusText');
    }) },
    { name: 'Check response returned by static method redirect(), status = 301, 302, 303, 307, 308', wpt: RSR, member: 'Response.redirect', run: t(function (G) {
      [301, 302, 303, 307, 308].forEach(function (s) {
        var r = G.Response.redirect(redirectUrl, s);
        eq(r.type, 'default', s + ' type');
        eq(r.redirected, false, s + ' redirected');
        eq(r.ok, false, s + ' ok');
        eq(r.status, s, s + ' status');
        eq(r.headers.get('Location'), redirectUrl, s + ' Location');
        eq(r.statusText, '', s + ' statusText');
      });
    }) },
    { name: 'Check error returned when giving invalid url to redirect()', wpt: RSR, member: 'Response.redirect', run: t(function (G) {
      throws(TypeError, function () { G.Response.redirect('http://:This is not an url'); });
    }) },
    { name: 'Check error returned when giving invalid status to redirect(), status = 200, 309, 400, 500', wpt: RSR, member: 'Response.redirect', run: t(function (G) {
      [200, 309, 400, 500].forEach(function (s) {
        throws(RangeError, function () { G.Response.redirect(redirectUrl, s); }, 'status ' + s);
      });
    }) }
  );
  jsonInits.forEach(function (c) {
    response.push({ name: 'Check response returned by static json() with init ' + JSON.stringify(c[0]), wpt: RSJ, member: 'Response.json', run: function (G) {
      var r = G.Response.json('hello world', c[0]);
      eq(r.type, 'default', 'type');
      eq(r.status, c[1], 'status');
      eq(r.statusText, c[2], 'statusText');
      eq(r.headers.get('content-type'), c[3], 'content-type');
      for (var k in c[4]) eq(r.headers.get(k), c[4][k], 'header ' + k);
      return r.json().then(function (d) { eq(d, 'hello world', 'body'); return ''; });
    } });
  });
  response.push(
    { name: 'Throws TypeError when calling static json() with a status of 204, 205, 304', wpt: RSJ, member: 'Response.json', run: t(function (G) {
      [204, 205, 304].forEach(function (s) {
        throws(TypeError, function () { G.Response.json('hello world', { status: s }); }, 'status ' + s);
      });
    }) },
    { name: 'Check static json() encodes JSON objects correctly', wpt: RSJ, member: 'Response.json', run: function (G) {
      return G.Response.json({ foo: 'bar' }).json().then(function (d) {
        eq(typeof d, 'object', 'typeof');
        eq(d.foo, 'bar', 'foo');
        return '';
      });
    } },
    { name: 'Check static json() throws when data is circular', wpt: RSJ, member: 'Response.json', run: t(function (G) {
      var a = { b: 1 };
      a.a = a;
      throws(TypeError, function () { G.Response.json(a); });
    }) },
    { name: 'Check static json() propagates JSON serializer errors', wpt: RSJ, member: 'Response.json', run: t(function (G) {
      var custom = new Error('bar');
      custom.name = 'CustomError';
      var o = {};
      Object.defineProperty(o, 'foo', { enumerable: true, get: function () { throw custom; } });
      var got = null;
      try { G.Response.json(o); } catch (e) { got = e; }
      eq(got, custom, 'the getter\'s error');
    }) }
  );
  [
    ['𝌆', [34, 240, 157, 140, 134, 34]],
    ['\udf06\ud834', [34, 92, 117, 100, 102, 48, 54, 92, 117, 100, 56, 51, 52, 34]],
    ['\udead', [34, 92, 117, 100, 101, 97, 100, 34]]
  ].forEach(function (c) {
    response.push({ name: 'Check response returned by static json() with input ' + JSON.stringify(c[0]), wpt: RSJ, member: 'Response.json', run: function (G) {
      return G.Response.json(c[0]).arrayBuffer().then(function (b) { same(bytes(b), c[1]); return ''; });
    } });
  });

  /* ====================================================================== */
  /* fetch: the fetch() method                                               */
  /* ====================================================================== */

  var RQH = 'basic/request-headers.any.js';
  var ACC = 'basic/accept-header.any.js';
  function originNow() { return location.protocol + '//' + location.host; }
  /* basic/request-headers.any.js, over /fx/echo instead of inspect-headers.py. */
  function requestHeaders(desc, method, makeBody, origin, length, type) {
    return { name: desc, wpt: RQH, needs: ['server-echo'], run: function (G) {
      var init = { method: method };
      var b = makeBody ? makeBody() : null;
      if (b) init.body = b;
      return echo(G, init).then(function (e) {
        ok('user-agent' in e.headers, 'Request has header user-agent');
        ok(!('accept-charset' in e.headers), 'Request has no header accept-charset');
        eq(hdr(e, 'origin'), origin === 'self' ? originNow() : origin, 'origin');
        if (length !== undefined) eq(hdr(e, 'content-length'), length, 'content-length');
        eq(hdr(e, 'content-type'), type, 'content-type');
        return '';
      });
    } };
  }
  function textBody() { return 'Request\'s body'; }

  var fetchChecks = members(null, ['fetch']).concat([
    requestHeaders('Fetch with GET', 'GET', null, null, null, null),
    // 'Fetch with HEAD' not ported: inspect-headers.py answers in response headers, /fx/echo in a body HEAD drops.
    requestHeaders('Fetch with POST without body', 'POST', null, 'self', '0', null),
    requestHeaders('Fetch with POST with text body', 'POST', textBody, 'self', '14', 'text/plain;charset=UTF-8'),
    requestHeaders('Fetch with PUT with body', 'PUT', textBody, 'self', '14', 'text/plain;charset=UTF-8'),
    requestHeaders('Fetch with POST with ArrayBuffer body', 'POST', function () { return new ArrayBuffer(4); }, 'self', '4', null),
    requestHeaders('Fetch with POST with Uint8Array body', 'POST', function () { return new Uint8Array(4); }, 'self', '4', null),
    requestHeaders('Fetch with POST with Blob body', 'POST', function () { return new Blob(['Test']); }, 'self', '4', null),
    requestHeaders('Fetch with POST with Blob body with mime type', 'POST', function () { return new Blob(['Test'], { type: 'text/maybe' }); }, 'self', '4', 'text/maybe'),
    { name: 'Request through fetch should have \'accept\' header with value \'*/*\'', wpt: ACC, needs: ['server-echo'], run: function (G) {
      return echo(G).then(function (e) { eq(hdr(e, 'accept'), '*/*'); return ''; });
    } },
    { name: 'Request through fetch should have \'accept\' header with value \'custom/*\'', wpt: ACC, needs: ['server-echo'], run: function (G) {
      return echo(G, { headers: [['Accept', 'custom/*']] }).then(function (e) { eq(hdr(e, 'accept'), 'custom/*'); return ''; });
    } },
    { name: 'Request through fetch should have a \'accept-language\' header', wpt: ACC, needs: ['server-echo'], run: function (G) {
      return echo(G).then(function (e) { ok('accept-language' in e.headers, 'no accept-language'); return ''; });
    } },
    { name: 'Request through fetch should have \'accept-language\' header with value \'bzh\'', wpt: ACC, needs: ['server-echo'], run: function (G) {
      return echo(G, { headers: [['Accept-Language', 'bzh']] }).then(function (e) { eq(hdr(e, 'accept-language'), 'bzh'); return ''; });
    } },
    { name: 'Fetch with HEAD with body', wpt: 'basic/request-head.any.js', run: function (G) {
      return rejects(TypeError, G.fetch(G.base + '/fx/text', { method: 'HEAD', body: 'test' })).then(function () { return ''; });
    } },
    { name: 'Fetching data:,response%27s%20body is OK', wpt: 'basic/scheme-data.any.js', member: 'Response#type', run: function (G) {
      return G.fetch('data:,response%27s%20body').then(function (r) {
        eq(r.status, 200, 'status');
        eq(r.statusText, 'OK', 'statusText');
        eq(r.type, 'basic', 'type');
        eq(r.headers.get('Content-Type'), 'text/plain;charset=US-ASCII', 'Content-Type');
        return r.text();
      }).then(function (x) { eq(x, 'response\'s body', 'body'); return ''; });
    } },
    { name: 'Fetching [GET] data:notAdataUrl.com is KO', wpt: 'basic/scheme-data.any.js', run: function (G) {
      return rejects(TypeError, G.fetch('data:notAdataUrl.com', { method: 'GET' })).then(function () { return ''; });
    } },
    // Spec, fetch() step 2: the Request constructor throws, fetch rejects with it.
    { name: 'fetch() with an invalid URL rejects with TypeError', wpt: null, run: function (G) {
      return rejects(TypeError, G.fetch('http://:not a valid URL')).then(function () { return ''; });
    } },
    { name: 'fetch() with a forbidden method rejects with TypeError', wpt: null, run: function (G) {
      return rejects(TypeError, G.fetch(G.base + '/fx/text', { method: 'TRACE' })).then(function () { return ''; });
    } },
    { name: 'fetch() resolves on an HTTP error status', wpt: null, needs: ['server-404'], run: function (G) {
      return G.fetch(G.base + '/fx/status/404').then(function (r) {
        eq(r.status, 404, 'status');
        eq(r.ok, false, 'ok');
        eq(r.statusText, 'Not Found', 'statusText');
        return '';
      });
    } },
    { name: 'Redirected response: redirected true, url is the final URL', wpt: null, needs: ['server-redirect'], member: 'Response#redirected', run: function (G) {
      return G.fetch(G.base + '/fx/redirect').then(function (r) {
        eq(r.redirected, true, 'redirected');
        eq(String(r.url).slice(-8), '/fx/text', 'url');
        eq(r.status, 200, 'status');
        return '';
      });
    } },
    { name: 'Fetched response: type basic, url is the request URL', wpt: null, member: 'Response#type', run: function (G) {
      return G.fetch(G.base + '/fx/text').then(function (r) {
        eq(r.type, 'basic', 'type');
        eq(r.redirected, false, 'redirected');
        eq(String(r.url).slice(-8), '/fx/text', 'url');
        return '';
      });
    } }
  ]);

  /* ====================================================================== */
  /* abort: AbortSignal / AbortController in fetch                           */
  /* ====================================================================== */

  var AG = 'abort/general.any.js';
  var JSONP = '/fx/json-small';
  function abortReason() { var e = new Error('error1'); e.name = 'error1'; return e; }
  function aborted(G) { var c = new G.AbortController(); c.abort(); return c.signal; }

  var abort = members(null, ['AbortController', 'AbortSignal', 'Request#signal']).concat([
    { name: 'Aborting rejects with AbortError', wpt: AG, member: 'Request#signal', run: function (G) {
      return rejectsName('AbortError', G.fetch(G.base + JSONP, { signal: aborted(G) })).then(function () { return ''; });
    } },
    { name: 'Aborting rejects with abort reason', wpt: AG, member: 'Request#signal', run: function (G) {
      var c = new G.AbortController();
      var err = abortReason();
      c.abort(err);
      return rejectsExactly(err, G.fetch(G.base + JSONP, { signal: c.signal }), 'fetch() should reject with abort reason').then(function () { return ''; });
    } },
    { name: 'Aborting rejects with abort reason when aborted after fetch() called', wpt: AG, member: 'Request#signal', run: function (G) {
      var c = new G.AbortController();
      var err = abortReason();
      var p = rejectsExactly(err, G.fetch(G.base + JSONP, { signal: c.signal }));
      c.abort(err);
      return p.then(function () { return ''; });
    } },
    { name: 'Request objects have a signal property', wpt: AG, member: 'Request#signal', run: t(function (G) {
      var r = new G.Request('');
      ok(Boolean(r.signal), 'Signal member is present & truthy');
      eq(r.signal.constructor, G.AbortSignal, 'constructor');
    }) },
    { name: 'Signal on request object', wpt: AG, member: 'Request#signal', run: function (G) {
      var signal = aborted(G);
      var r = new G.Request(G.base + JSONP, { signal: signal });
      ok(Boolean(r.signal), 'Signal member is present & truthy');
      eq(r.signal.constructor, G.AbortSignal, 'constructor');
      ne(r.signal, signal, 'Request has a new signal, not a reference');
      eq(r.signal.aborted, true, 'Request\'s signal has aborted');
      return rejectsName('AbortError', G.fetch(r)).then(function () { return ''; });
    } },
    { name: 'Signal on request object created from request object', wpt: AG, member: 'Request#signal', run: function (G) {
      var r = new G.Request(new G.Request(G.base + JSONP, { signal: aborted(G) }));
      return rejectsName('AbortError', G.fetch(r)).then(function () { return ''; });
    } },
    { name: 'Signal on request object created from request object, with signal on second request', wpt: AG, member: 'Request#signal', run: function (G) {
      var r = new G.Request(new G.Request(G.base + JSONP), { signal: aborted(G) });
      return rejectsName('AbortError', G.fetch(r)).then(function () { return ''; });
    } },
    { name: 'Signal retained after unrelated properties are overridden by fetch', wpt: AG, member: 'Request#signal', run: function (G) {
      var r = new G.Request(G.base + JSONP, { signal: aborted(G) });
      return rejectsName('AbortError', G.fetch(r, { method: 'POST' })).then(function () { return ''; });
    } },
    { name: 'Signal removed by setting to null', wpt: AG, member: 'Request#signal', run: function (G) {
      var r = new G.Request(G.base + JSONP, { signal: aborted(G) });
      return G.fetch(r, { signal: null }).then(function (res) { return res.json(); }).then(function (d) {
        eq(d.items.length, 4, 'Fetch fully completes');
        return '';
      });
    } },
    { name: 'Already aborted signal rejects immediately', wpt: AG, member: 'Request#signal', run: function (G) {
      var log = [];
      return Promise.all([
        G.fetch(G.base + JSONP, { signal: aborted(G) }).then(
          function () { throw A('Fetch must not resolve'); },
          function () { log.push('fetch-reject'); }
        ),
        Promise.resolve().then(function () { log.push('next-microtask'); })
      ]).then(function () { same(log, ['fetch-reject', 'next-microtask']); return ''; });
    } },
    { name: 'response.text() rejects if already aborted', wpt: AG, member: 'Request#signal', run: function (G) {
      var c = new G.AbortController();
      return G.fetch(G.base + JSONP, { signal: c.signal }).then(function (r) {
        c.abort();
        return rejectsName('AbortError', r.text());
      }).then(function () { return ''; });
    } },
    { name: 'Call text() twice on aborted response', wpt: AG, member: 'Request#signal', run: function (G) {
      var c = new G.AbortController();
      var res;
      return G.fetch(G.base + JSONP, { signal: c.signal }).then(function (r) {
        res = r;
        c.abort();
        return rejectsName('AbortError', res.text());
      }).then(function () { return rejectsName('AbortError', res.text()); }).then(function () { return ''; });
    } },
    { name: 'Calling text() on an aborted request', wpt: 'abort/request.any.js', member: 'Request#signal', run: function (G) {
      var c = new G.AbortController();
      var r = new G.Request(G.base + JSONP, { method: 'post', signal: c.signal, body: null });
      c.abort();
      return r.text().then(function () { return ''; });
    } }
  ]);

  var sections = [
    { id: 'surface', title: 'unfetch surface (shim-works extras)', href: null, checks: surface },
    { id: 'headers', title: 'Headers class', href: SPEC_URL + '#headers-class', checks: headers },
    { id: 'body', title: 'Body mixin', href: SPEC_URL + '#body-mixin', checks: body },
    { id: 'request', title: 'Request class', href: SPEC_URL + '#request-class', checks: request },
    { id: 'response', title: 'Response class', href: SPEC_URL + '#response-class', checks: response },
    { id: 'fetch', title: 'fetch() method', href: SPEC_URL + '#fetch-method', checks: fetchChecks },
    { id: 'abort', title: 'AbortSignal in fetch', href: SPEC_URL + '#abortcontroller-and-abortsignal', checks: abort }
  ];

  var NEEDS = { 'server-echo': 'echo', 'server-headers': 'headers', 'server-404': 'notFound', 'server-redirect': 'redirect' };

  /** Runs every check in turn, one at a time; done(results). */
  // The global each section is about.
  var REQUIRES = { headers: 'Headers', body: 'Response', request: 'Request', response: 'Response', abort: 'AbortController' };

  function run(env, done) {
    env = env || {};
    var routes = env.routes || {};
    var nativeFetch = window.fetch;
    var G = {
      // Native fetch needs window as `this`.
      fetch: function (input, init) { return nativeFetch.call(window, input, init); },
      Headers: window.Headers,
      Request: window.Request,
      Response: window.Response,
      AbortController: window.AbortController,
      AbortSignal: window.AbortSignal,
      base: env.base || ''
    };
    var todo = [];
    for (var s = 0; s < sections.length; s++) {
      for (var c = 0; c < sections[s].checks.length; c++) todo.push([sections[s].id, sections[s].checks[c]]);
    }
    var results = [];

    function next(i) {
      if (i >= todo.length) return done(results);
      var check = todo[i][1];
      var row = { section: todo[i][0], name: check.name, wpt: check.wpt || null, status: '', detail: '' };
      var finished = false;
      function finish(status, detail) {
        if (finished) return;
        finished = true;
        row.status = status;
        row.detail = detail;
        results.push(row);
        // A fresh stack per check: a long synchronous run can't grow it.
        setTimeout(function () { next(i + 1); }, 0);
      }
      function settle(d) { finish(d == null || d === '' ? 'pass' : 'fail', d == null ? '' : String(d)); }
      function error(e, how) { finish('fail', e && e.spec !== undefined ? e.spec : how + ' ' + show(e)); }

      var needs = check.needs || [];
      for (var n = 0; n < needs.length; n++) {
        if (!routes[NEEDS[needs[n]]]) return finish('n/a', 'needs ' + needs[n]);
      }
      // A library without the section's class at all (unfetch has no Headers) has
      // not implemented the section; its rows aren't failures of something it claims.
      var requires = REQUIRES[todo[i][0]];
      if (requires && !hasMember(G, requires)) return finish('not-implemented', 'no ' + requires);
      if (check.member && !hasMember(G, check.member)) return finish('not-implemented', 'no ' + check.member);

      var timer = setTimeout(function () { finish('fail', 'timed out'); }, TIMEOUT);
      var p;
      try {
        p = check.run(G);
      } catch (e) {
        clearTimeout(timer);
        return error(e, 'threw');
      }
      if (!p || typeof p.then !== 'function') {
        clearTimeout(timer);
        return settle(p);
      }
      p.then(function (d) { clearTimeout(timer); settle(d); }, function (e) { clearTimeout(timer); error(e, 'rejected'); });
    }
    next(0);
  }

  window.SPEC = { sections: sections, run: run };
})();
