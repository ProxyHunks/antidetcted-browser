'use strict';
// Logic tests: no Electron, no real AliasMode. Run: npm test
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseProxyString, toUrl } = require('../electron/proxy');
const { normalizeBase, createClient, request } = require('../electron/aliasmode');
const { Store } = require('../electron/store');
const { createHandlers } = require('../electron/handlers');
const { startMock } = require('./mock-aliasmode');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ab-test-'));
const host = { encrypt: (s) => 'plain:' + s, decrypt: (s) => s.replace(/^plain:/, ''), saveFile: async (n) => '/tmp/' + n, openPath: async () => {}, version: 'test' };

test('parseProxyString understands every common format', () => {
  assert.deepStrictEqual(parseProxyString('1.2.3.4:8080'), { type: 'http', host: '1.2.3.4', port: 8080, username: '', password: '' });
  assert.deepStrictEqual(parseProxyString('h.example:3128:bob:s3cret'), { type: 'http', host: 'h.example', port: 3128, username: 'bob', password: 's3cret' });
  assert.deepStrictEqual(parseProxyString('bob:s3cret@h.example:3128'), { type: 'http', host: 'h.example', port: 3128, username: 'bob', password: 's3cret' });
  assert.deepStrictEqual(parseProxyString('socks5://bob:p%40ss@h.example:1080'), { type: 'socks5', host: 'h.example', port: 1080, username: 'bob', password: 'p@ss' });
  assert.strictEqual(parseProxyString('socks5h://h.example:1080').type, 'socks5');
  assert.strictEqual(parseProxyString('h.example:1080', 'socks5').type, 'socks5');
  for (const bad of ['', '   ', 'nonsense', 'h:99999', 'h:0', 'h:abc', 'a:b:c', null, undefined]) assert.strictEqual(parseProxyString(bad), null, String(bad));
  assert.strictEqual(toUrl({ type: 'http', host: 'h', port: 1, username: 'a b', password: 'p@:' }), 'http://a%20b:p%40%3A@h:1');
});

test('normalizeBase only allows loopback http', () => {
  assert.strictEqual(normalizeBase(), 'http://127.0.0.1:50400');
  assert.strictEqual(normalizeBase('http://localhost:51000'), 'http://localhost:51000');
  for (const bad of ['http://192.168.1.5:50400', 'http://example.com', 'https://127.0.0.1:50400', 'nope']) assert.throws(() => normalizeBase(bad), bad);
});

test('Store persists, survives restarts, and keeps a corrupt file', () => {
  const dir = tmp();
  const s = new Store(dir);
  const p = s.create('proxies', { name: 'a' });
  s.update('proxies', p.id, { name: 'b' });
  s.flush();
  assert.strictEqual(new Store(dir).get('proxies', p.id).name, 'b');
  fs.writeFileSync(path.join(dir, 'data.json'), '{not json');
  const s2 = new Store(dir);
  assert.deepStrictEqual(s2.data.proxies, []);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('corrupt')));
});

test('client reports AliasMode offline clearly', async () => {
  await assert.rejects(request('http://127.0.0.1:1', 'GET', '/api/v1/status'), /not running/);
});

test('full profile lifecycle through handlers against the mock API', async () => {
  const mock = await startMock({ port: 0, startDelay: 50, stopDelay: 20 });
  try {
    const store = new Store(tmp());
    store.setSettings({ baseUrl: `http://127.0.0.1:${mock.port}`, launchArgs: ['--start-maximized', ''] });
    const H = createHandlers({ store, host });

    assert.strictEqual((await H['am:status']()).online, true);

    // create with proxy, group, account, screen, runtime
    const r = await H['profiles:create']({
      name: '  Shop-A ', group: 'Shop accounts', domain: 'shop.example', username: 'u', password: ' p ', twofa: 'ABCD',
      proxy: { raw: 'bob:s3cret@10.0.0.1:8080', type: 'http' }, screen: '1920_1080', runtime: 'cloakbrowser', notes: 'my note',
    });
    assert.ok(r.id);
    const created = mock.state.calls.find((c) => c.path === '/api/v1/user/create').body;
    assert.strictEqual(created.name, 'Shop-A');
    assert.strictEqual(created.group_id, 'Shop accounts');
    assert.strictEqual(created.password, ' p ', 'secrets are not trimmed');
    assert.strictEqual(created.fakey, 'ABCD');
    assert.deepStrictEqual(created.user_proxy_config, { proxy_type: 'http', proxy_host: '10.0.0.1', proxy_port: '8080', proxy_user: 'bob', proxy_password: 's3cret' });
    assert.deepStrictEqual(created.fingerprint_config, { screen_resolution: '1920_1080' });
    assert.strictEqual(created.chromium_runtime, 'cloakbrowser');
    assert.strictEqual(created.engine, undefined);

    // local meta never stores the proxy password
    const meta = store.data.meta[r.id];
    assert.deepStrictEqual(meta.proxy, { type: 'http', host: '10.0.0.1', port: 8080, hasAuth: true });
    assert.ok(!JSON.stringify(store.data).includes('s3cret'));

    // firefox maps to engine
    const ff = await H['profiles:create']({ name: 'FF', runtime: 'firefox' });
    assert.strictEqual(mock.state.calls.filter((c) => c.path === '/api/v1/user/create').pop().body.engine, 'firefox');

    // list merges meta and group names
    let list = await H['profiles:list']();
    assert.strictEqual(list.profiles.length, 2);
    const row = list.profiles.find((p) => p.id === r.id);
    assert.strictEqual(row.group, 'Shop accounts');
    assert.strictEqual(row.meta.notes, 'my note');
    assert.ok(list.groups.includes('Shop accounts'));
    assert.strictEqual(list.profiles.find((p) => p.id === ff.id).group, '', 'ungrouped "0" becomes empty');

    // validation errors
    await assert.rejects(H['profiles:create']({ name: 'x', proxy: { raw: 'garbage' } }), /Proxy not recognised/);
    await assert.rejects(H['profiles:create']({ name: 'x', screen: 'big' }), /Screen size/);

    // start -> starting -> running -> stop
    const starting = H['browser:start']({ id: r.id });
    await new Promise((res) => setTimeout(res, 15));
    assert.strictEqual((await H['browser:active']({ ids: [r.id] }))[r.id].lifecycle, 'starting');
    await starting;
    const act = await H['browser:active']({ ids: [r.id, ff.id, 'nope'] });
    assert.deepStrictEqual([act[r.id].status, act[r.id].lifecycle], ['Active', 'running']);
    assert.strictEqual(act[ff.id].status, 'Inactive');
    const startCall = mock.state.calls.find((c) => c.path === '/api/v1/browser/start');
    assert.deepStrictEqual(JSON.parse(startCall.query.launch_args), ['--start-maximized'], 'blank args dropped');
    assert.ok(!JSON.stringify(act).includes('ws://'), 'CDP endpoint must not reach the UI');

    // cookies need a running browser
    const cookies = await H['cookies:get']({ id: r.id, urls: 'https://a.example, https://b.example' });
    assert.strictEqual(cookies.length, 2);
    await assert.rejects(H['cookies:get']({ id: ff.id }), /not running/);

    await H['browser:stop']({ id: r.id });
    assert.strictEqual((await H['browser:active']({ ids: [r.id] }))[r.id].status, 'Inactive');

    // update: rename + replace proxy; notes-only change makes no API call; remove proxy
    await H['profiles:update']({ id: r.id, patch: { name: 'Shop-B', proxyAction: 'replace', proxy: { raw: '10.0.0.2:3128:a:b' } } });
    assert.strictEqual(mock.state.profiles.get(r.id).name, 'Shop-B');
    assert.strictEqual(mock.state.profiles.get(r.id).proxy.proxy_host, '10.0.0.2');
    assert.strictEqual(store.data.meta[r.id].proxy.host, '10.0.0.2');
    const before = mock.state.calls.length;
    await H['profiles:update']({ id: r.id, patch: { notes: 'only local' } });
    assert.strictEqual(mock.state.calls.length, before, 'no API call for local-only change');
    assert.strictEqual(store.data.meta[r.id].notes, 'only local');
    await H['profiles:update']({ id: r.id, patch: { proxyAction: 'remove' } });
    assert.strictEqual(mock.state.profiles.get(r.id).proxy, null);
    assert.strictEqual(store.data.meta[r.id].proxy, null);
    await assert.rejects(H['profiles:update']({ id: r.id, patch: { name: '  ' } }), /empty/);
    await assert.rejects(H['profiles:update']({ id: r.id, patch: { proxyAction: 'replace', proxy: { raw: '' } } }), /Enter the new proxy/);

    // cache + groups
    await H['cache:clear']({ ids: [r.id, ff.id] });
    assert.deepStrictEqual(mock.state.calls.filter((c) => c.path.includes('delete-cache')).pop().body.profile_id, [r.id, ff.id]);
    await H['groups:create']({ name: ' Empty group ' });
    assert.ok((await H['profiles:list']()).groups.includes('Empty group'));
    await assert.rejects(H['groups:create']({ name: ' ' }), /group name/);

    // delete: locked profiles stay (and keep their local meta)
    mock.state.lockedIds.add(ff.id);
    const del = await H['profiles:delete']({ ids: [r.id, ff.id] });
    assert.deepStrictEqual(del, { deleted: 1, locked: [ff.id] });
    assert.ok(!store.data.meta[r.id] && store.data.meta[ff.id]);
    list = await H['profiles:list']();
    assert.deepStrictEqual(list.profiles.map((p) => p.id), [ff.id]);
    await assert.rejects(H['profiles:delete']({ ids: [] }), /Nothing selected/);
  } finally { await mock.close(); }
});

test('mock follows the documented method rules and errors', async () => {
  const mock = await startMock({ port: 0 });
  const base = `http://127.0.0.1:${mock.port}`;
  try {
    await assert.rejects(request(base, 'GET', '/api/v1/user/create'), /unknown route/);
    await assert.rejects(request(base, 'POST', '/api/v1/user/list'), /unknown route/);
    await assert.rejects(request(base, 'GET', '/api/v1/browser/start'), /missing user_id/);
    await assert.rejects(request(base, 'GET', '/api/v1/browser/start', { query: { user_id: 'zzz' } }), /no such profile: zzz/);
    await assert.rejects(request(base, 'POST', '/api/v1/user/update', { body: { user_id: 'zzz', name: 'x' } }), /no such profile/);
    const c = createClient(() => base);
    await assert.rejects(c.userUpdate({}), /missing user_id/);
    const g = await c.groupCreate('  g1 ');
    assert.strictEqual(g.group_id, 'g1');
    assert.strictEqual((await c.groupCreate('g1')).group_id, 'g1');
  } finally { await mock.close(); }
});

test('client pages through more than one page of profiles', async () => {
  const mock = await startMock({ port: 0 });
  try {
    const c = createClient(() => `http://127.0.0.1:${mock.port}`);
    for (let i = 0; i < 205; i++) await c.userCreate({ name: 'p' + i });
    const all = await c.userListAll();
    assert.strictEqual(all.length, 205);
    assert.strictEqual(new Set(all.map((p) => p.user_id)).size, 205);
  } finally { await mock.close(); }
});

test('saved proxies: sealed password, check runs through the proxy with credentials', async () => {
  let seenAuth = null, seenUrl = null;
  const upstream = http.createServer((req, res) => {
    seenAuth = req.headers['proxy-authorization'];
    seenUrl = req.url;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'success', query: '41.89.1.2', country: 'Kenya', countryCode: 'KE', regionName: 'Nairobi', city: 'Nairobi', timezone: 'Africa/Nairobi', lat: -1.28, lon: 36.82, isp: 'Test ISP' }));
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  process.env.AB_INFO_URL = 'http://ipinfo.test/json';
  try {
    const store = new Store(tmp());
    const H = createHandlers({ store, host });
    const saved = await H['proxies:create']({ name: 'Test', raw: `bob:s3cret@127.0.0.1:${upstream.address().port}`, type: 'http' });
    assert.strictEqual(saved.hasAuth, true);
    assert.ok(!('password' in saved));
    assert.ok(store.data.proxies[0].password.startsWith('plain:'), 'password goes through host.encrypt');

    const res = await H['proxies:check']({ id: saved.id });
    assert.strictEqual(res.ok, true, res.error);
    assert.deepStrictEqual([res.ip, res.countryCode, res.timezone], ['41.89.1.2', 'KE', 'Africa/Nairobi']);
    assert.strictEqual(seenUrl, 'http://ipinfo.test/json');
    assert.strictEqual(seenAuth, 'Basic ' + Buffer.from('bob:s3cret').toString('base64'));
    assert.strictEqual((await H['proxies:list']())[0].lastCheck.ok, true);

    // using a saved proxy when creating a profile sends the real credentials, not the sealed text
    const mock = await startMock({ port: 0 });
    try {
      store.setSettings({ baseUrl: `http://127.0.0.1:${mock.port}` });
      await H['profiles:create']({ name: 'WithSaved', proxy: { savedId: saved.id } });
      const cfg = mock.state.calls.find((c) => c.path === '/api/v1/user/create').body.user_proxy_config;
      assert.strictEqual(cfg.proxy_password, 's3cret');
    } finally { await mock.close(); }

    const bad = await H['proxy:check']({ raw: '127.0.0.1:1', type: 'http' });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual((await H['proxy:check']({ raw: '' })).ok, false);
  } finally {
    delete process.env.AB_INFO_URL;
    upstream.close();
  }
});

test('settings validation', async () => {
  const H = createHandlers({ store: new Store(tmp()), host });
  assert.strictEqual((await H['settings:get']()).baseUrl, 'http://127.0.0.1:50400');
  await assert.rejects(H['settings:set']({ baseUrl: 'http://10.0.0.5:50400' }), /127\.0\.0\.1/);
  const s = await H['settings:set']({ baseUrl: 'http://localhost:50401', launchArgs: [' --a ', '', '--b'] });
  assert.deepStrictEqual([s.baseUrl, s.launchArgs], ['http://localhost:50401', ['--a', '--b']]);
  await assert.rejects(H['settings:set']({ launchArgs: 'x' }), /list/);
  assert.strictEqual(H['__proto__'], undefined);
  assert.strictEqual(H.constructor, undefined);
});

test('csv: quotes, newlines, BOM, and formula-safe export', () => {
  const csv = require('../electron/csv');
  assert.deepStrictEqual(csv.parse('﻿a,b\r\n"x,1","say ""hi""\nthere"\r\n'), [['a', 'b'], ['x,1', 'say "hi"\nthere']]);
  assert.throws(() => csv.parse('a,"b'), /quote/);
  const out = csv.stringify([['=cmd', 'ok'], ['a,b', '"q"']]);
  assert.ok(out.includes("'=cmd"), 'formula cells are neutralised');
  assert.deepStrictEqual(csv.parse(out).map((r) => r.map((c) => c.replace(/^'/, ''))), [['=cmd', 'ok'], ['a,b', '"q"']]);
});

test('import, export, tags, bulk proxies, assign proxy and activity log', async () => {
  const mock = await startMock({ port: 0 });
  const saved = [];
  const h2 = { ...host, saveFile: async (n, t) => { saved.push([n, t]); return '/tmp/' + n; } };
  try {
    const store = new Store(tmp());
    store.setSettings({ baseUrl: `http://127.0.0.1:${mock.port}` });
    const H = createHandlers({ store, host: h2 });

    const text = 'name,group,proxy,proxy_type,platform,tags,notes\nA-1,Ads,h.example:8080:u:p,http,x.com,"vip, kenya",note\nA-2,Ads,,,,,\nA-1,Ads,,,,,\n,Ads,,,,,\nA-4,,bad proxy,,,,\n';
    const pr = await H['profiles:importParse']({ text });
    assert.deepStrictEqual([pr.ok, pr.bad], [2, 3]);
    assert.strictEqual(pr.rows[0].proxyLabel, 'HTTP h.example:8080');
    assert.deepStrictEqual(pr.rows[0].tags, ['vip', 'kenya']);
    await assert.rejects(H['profiles:importParse']({ text: 'foo,bar\n1,2' }), /name/);

    const res = await H['profiles:importRun']({ rows: pr.rows.filter((r) => !r.error) });
    assert.ok(res.every((r) => r.ok), JSON.stringify(res));
    const list = await H['profiles:list']();
    const a1 = list.profiles.find((p) => p.name === 'A-1');
    assert.strictEqual(a1.group, 'Ads');
    assert.deepStrictEqual(a1.meta.tags, ['vip', 'kenya']);
    assert.strictEqual(a1.meta.proxy.host, 'h.example');
    assert.ok(!JSON.stringify(store.data.meta).includes(':p'), 'no proxy password in meta');

    // tags
    await H['profiles:tags']({ ids: list.profiles.map((p) => p.id), add: ['Batch1'], remove: ['kenya'] });
    const l2 = (await H['profiles:list']()).profiles.find((p) => p.name === 'A-1');
    assert.deepStrictEqual(l2.meta.tags, ['vip', 'Batch1']);

    // export never contains credentials
    const ex = await H['profiles:export']({});
    assert.strictEqual(ex.count, 2);
    assert.ok(!saved[0][1].includes('u:p') && !saved[0][1].includes('secret'));
    assert.ok(saved[0][1].includes('http://h.example:8080'));

    // bulk proxies: dedupe, comments, invalid lines reported by number only
    const b = await H['proxies:bulkCreate']({ text: '# comment\n1.1.1.1:80\n1.1.1.1:80\n2.2.2.2:81:bob:pw\nnonsense\n\n', type: 'http' });
    assert.deepStrictEqual([b.added, b.skipped, b.invalid], [2, 1, [5]]);
    assert.ok(store.data.proxies[1].password.startsWith('plain:'));

    // assign: rotate across two proxies, then remove
    const ps = await H['proxies:list']();
    const ids = list.profiles.map((p) => p.id);
    const as = await H['profiles:assignProxy']({ ids, mode: 'rotate', savedIds: ps.map((p) => p.id) });
    assert.ok(as.every((x) => x.ok), JSON.stringify(as));
    const l3 = (await H['profiles:list']()).profiles;
    assert.notStrictEqual(l3[0].meta.proxy.host, l3[1].meta.proxy.host);
    await assert.rejects(H['profiles:assignProxy']({ ids, mode: 'same', savedIds: [] }), /saved proxy/);
    await H['profiles:assignProxy']({ ids, mode: 'remove' });
    assert.strictEqual((await H['profiles:list']()).profiles[0].meta.proxy, null);

    // activity log
    const lg = await H['log:list']({});
    const kinds = new Set(lg.map((e) => e.action));
    for (const k of ['create', 'import', 'export', 'update', 'tags', 'proxies']) assert.ok(kinds.has(k), k);
    assert.ok(!JSON.stringify(lg).match(/secret|:pw|bob/), 'log holds no secrets');
    await H['log:clear']();
    assert.strictEqual((await H['log:list']({})).length, 0);
  } finally { await mock.close(); }
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n      ')); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} passed`);
  process.exit(process.exitCode || 0);
})();
