'use strict';
/**
 * All app logic behind the UI. Shared by the Electron main process and the browser dev bridge,
 * so it must not import 'electron'. Anything OS-specific comes in through `host`.
 *
 * host = { encrypt(str)->str, decrypt(str)->str, saveFile(name, text)->Promise<path|null>, openPath(p), version }
 */
const { createClient, normalizeBase, DEFAULT_BASE } = require('./aliasmode');
const { parseProxyString, checkProxy } = require('./proxy');
const csv = require('./csv');

const RUNTIMES = ['default', 'cloakbrowser', 'firefox'];
const SCREEN_RE = /^\d{3,5}_\d{3,5}$/;
const str = (v) => (typeof v === 'string' ? v : '');

const MAX_IMPORT_ROWS = 500;
const MAX_TAGS = 6;

function normTags(v) {
  const list = Array.isArray(v) ? v : str(v).split(',');
  const out = [];
  for (const t of list) {
    const x = str(t).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24);
    if (x && !out.some((y) => y.toLowerCase() === x.toLowerCase())) out.push(x);
  }
  return out.slice(0, MAX_TAGS);
}

const SOLVER_DEFAULTS = { v2checkbox: true, v2invisible: true, v3: true, enterprise: false, mode: 'auto', delayMin: 1, delayMax: 3 };

function createHandlers({ store, host }) {
  const am = createClient(() => store.data.settings.baseUrl || DEFAULT_BASE);
  const launchArgs = () => {
    const a = (store.data.settings.launchArgs || []).filter(Boolean);
    const ext = (store.data.settings.extensions || []).filter(Boolean);
    return ext.length ? [...a, '--load-extension=' + ext.join(',')] : a;
  };

  const seal = (s) => (s ? host.encrypt(s) : '');
  const unseal = (s) => (s ? host.decrypt(s) : '');

  const proxyConfig = (p) => {
    const c = { proxy_type: p.type, proxy_host: p.host, proxy_port: String(p.port) };
    if (p.username) c.proxy_user = p.username;
    if (p.password) c.proxy_password = p.password;
    return c;
  };
  const publicProxy = (p) => (p ? { type: p.type, host: p.host, port: p.port, hasAuth: !!p.username } : null);

  /** input: { savedId } | { raw, type } | null  ->  { type, host, port, username, password } | null */
  function resolveProxy(input) {
    if (!input) return null;
    if (input.savedId) {
      const s = store.data.proxies.find((x) => x.id === input.savedId);
      if (!s) throw new Error('That saved proxy no longer exists');
      return { type: s.type, host: s.host, port: s.port, username: s.username || '', password: unseal(s.password) };
    }
    const raw = str(input.raw).trim();
    if (!raw) return null;
    const p = parseProxyString(raw, ['http', 'https', 'socks5'].includes(input.type) ? input.type : 'http');
    if (!p) throw new Error('Proxy not recognised. Use host:port, host:port:user:pass, user:pass@host:port or scheme://user:pass@host:port');
    return p;
  }

  function accountFields(src, body) {
    const plain = [['domain', 'domain_name'], ['username', 'username'], ['email', 'email']];
    for (const [k, key] of plain) if (str(src[k]).trim()) body[key] = str(src[k]).trim();
    const secret = [['password', 'password'], ['emailPassword', 'email_password'], ['twofa', 'fakey']];
    for (const [k, key] of secret) if (str(src[k])) body[key] = str(src[k]);
  }

  const names = new Map(); // profile id -> name, for readable activity log lines (not persisted)
  const log = (action, id, detail) => {
    try { store.addLog({ action, id: id || '', name: (id && names.get(id)) || '', detail: detail || '' }); } catch { /* logging never breaks an action */ }
  };
  const blankMeta = () => ({ proxy: null, runtime: 'default', domain: '', screen: 'auto', notes: '', tags: [] });

  const H = Object.create(null);

  // ---------- connection ----------
  H['am:status'] = async () => {
    try {
      const d = await am.status();
      return { online: true, admission: d.admission || null };
    } catch (e) {
      return { online: false, error: e.message };
    }
  };

  // ---------- profiles ----------
  H['profiles:list'] = async () => {
    const [list, groups] = await Promise.all([
      am.userListAll({ user_sort: JSON.stringify({ created_time: 'desc' }) }),
      am.groupListAll().catch(() => []),
    ]);
    const profiles = list.map((x) => ({
      id: x.user_id,
      name: x.name || x.user_id,
      group: x.group_id && x.group_id !== '0' ? x.group_id : '',
      serial: x.serial_number || '',
      created: x.created_time || 0,
      lastOpen: x.last_open_time || 0,
      fpVerdict: x.fp_verdict || '',
      meta: store.data.meta[x.user_id] || null,
      solver: !(store.data.meta[x.user_id] && store.data.meta[x.user_id].solver === false),
    }));
    profiles.forEach((p) => names.set(p.id, p.name));
    const gset = new Set(groups.map((g) => g.group_name).filter(Boolean));
    profiles.forEach((p) => p.group && gset.add(p.group));
    return { profiles, groups: [...gset].sort((a, b) => a.localeCompare(b)) };
  };

  H['profiles:solver'] = async ({ id, enabled }) => {
    const key = str(id);
    if (!key) throw new Error('Missing profile');
    const meta = store.data.meta[key] || (store.data.meta[key] = blankMeta());
    meta.solver = !!enabled;
    store.flush();
    return { id: key, solver: meta.solver };
  };

  H['profiles:create'] = async (inp) => {
    const body = {};
    if (str(inp.name).trim()) body.name = str(inp.name).trim();
    if (str(inp.group).trim()) body.group_id = str(inp.group).trim();
    accountFields(inp, body);

    const proxy = resolveProxy(inp.proxy);
    if (proxy) body.user_proxy_config = proxyConfig(proxy);

    const screen = str(inp.screen) || 'auto';
    if (screen !== 'auto') {
      if (!SCREEN_RE.test(screen)) throw new Error('Screen size must look like 1920_1080');
      body.fingerprint_config = { screen_resolution: screen };
    }
    const runtime = RUNTIMES.includes(inp.runtime) ? inp.runtime : 'default';
    if (runtime === 'firefox') body.engine = 'firefox';
    else if (runtime === 'cloakbrowser') body.chromium_runtime = 'cloakbrowser';

    const r = await am.userCreate(body);
    store.data.meta[r.id] = { proxy: publicProxy(proxy), runtime, domain: body.domain_name || '', screen, notes: str(inp.notes).trim(), tags: normTags(inp.tags) };
    names.set(r.id, body.name || r.id);
    log('create', r.id, proxy ? 'with proxy' : '');
    store.save();

    if (inp.openAfter) {
      try { await am.browserStart(r.id, launchArgs()); }
      catch (e) { return { id: r.id, openError: e.message }; }
    }
    return { id: r.id };
  };

  H['profiles:update'] = async ({ id, patch }) => {
    if (!id) throw new Error('Missing profile');
    const body = { user_id: id };
    if (patch.name !== undefined) {
      if (!str(patch.name).trim()) throw new Error('Name cannot be empty');
      body.name = str(patch.name).trim();
    }
    // Only send account fields the user actually typed; empty means "leave as is".
    const acc = {};
    accountFields(patch, acc);
    delete acc.domain_name; // not updatable through the API
    Object.assign(body, acc);

    let proxy = null;
    if (patch.proxyAction === 'remove') body.user_proxy_config = { proxy_soft: 'no_proxy' };
    else if (patch.proxyAction === 'replace') {
      proxy = resolveProxy(patch.proxy);
      if (!proxy) throw new Error('Enter the new proxy, or choose Remove proxy');
      body.user_proxy_config = proxyConfig(proxy);
    }

    if (Object.keys(body).length > 1) await am.userUpdate(body);

    const meta = store.data.meta[id] || (store.data.meta[id] = blankMeta());
    if (patch.proxyAction === 'remove') meta.proxy = null;
    if (patch.proxyAction === 'replace') meta.proxy = publicProxy(proxy);
    if (patch.notes !== undefined) meta.notes = str(patch.notes).trim();
    if (patch.tags !== undefined) meta.tags = normTags(patch.tags);
    if (body.name) names.set(id, body.name);
    const what = [body.name && 'name', patch.proxyAction === 'replace' && 'proxy changed', patch.proxyAction === 'remove' && 'proxy removed', Object.keys(acc).length && 'account details', patch.notes !== undefined && 'notes', patch.tags !== undefined && 'tags'].filter(Boolean);
    log('update', id, what.join(', '));
    store.save();
    return {};
  };

  H['profiles:delete'] = async ({ ids }) => {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Nothing selected');
    const r = await am.userDelete(ids);
    const locked = new Set(r.locked || []);
    ids.filter((i) => !locked.has(i)).forEach((i) => { log('delete', i); delete store.data.meta[i]; });
    store.save();
    return { deleted: r.deleted || 0, locked: r.locked || [] };
  };


  // ---------- tags ----------
  H['profiles:tags'] = async ({ ids, add, remove }) => {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Nothing selected');
    const addT = normTags(add), rem = normTags(remove).map((x) => x.toLowerCase());
    if (!addT.length && !rem.length) throw new Error('Enter a tag');
    let changed = 0;
    for (const id of ids.slice(0, 1000)) {
      const meta = store.data.meta[str(id)] || (store.data.meta[str(id)] = blankMeta());
      const before = (meta.tags || []).join('|');
      meta.tags = normTags([...(meta.tags || []).filter((t) => !rem.includes(t.toLowerCase())), ...addT]);
      if (meta.tags.join('|') !== before) { changed++; log('tags', id, [addT.length && '+' + addT.join(' +'), rem.length && '-' + rem.join(' -')].filter(Boolean).join(' ')); }
    }
    store.save();
    return { changed };
  };

  // ---------- import / export ----------
  const IMPORT_COLS = ['name', 'group', 'proxy', 'proxy_type', 'platform', 'tags', 'notes'];

  H['profiles:template'] = async () => host.saveFile('profiles-template.csv', csv.stringify([
    IMPORT_COLS,
    ['Shop-01', 'Shop accounts', 'host.example.com:8080:user:pass', 'http', 'amazon.com', 'vip, kenya', 'First account'],
    ['Shop-02', 'Shop accounts', '', '', '', '', ''],
  ]));

  /** Reads CSV text and says what would be imported. Creates nothing. */
  H['profiles:importParse'] = async ({ text }) => {
    const src = str(text);
    if (!src.trim()) throw new Error('The file is empty');
    if (src.length > 2 * 1024 * 1024) throw new Error('The file is larger than 2 MB');
    const all = csv.parse(src);
    const head = all[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
    const idx = Object.fromEntries(IMPORT_COLS.map((c) => [c, head.indexOf(c)]));
    if (idx.name < 0) throw new Error('The first row must be a header with at least a "name" column. Use "Download template" for an example.');
    const body = all.slice(1);
    if (!body.length) throw new Error('The file has a header but no profiles');
    if (body.length > MAX_IMPORT_ROWS) throw new Error(`Too many rows (${body.length}). Import up to ${MAX_IMPORT_ROWS} at a time.`);
    const seen = new Set();
    const rows = body.map((r, n) => {
      const get = (c) => (idx[c] >= 0 ? str(r[idx[c]]).trim() : '');
      const row = { line: n + 2, name: get('name'), group: get('group'), proxy: get('proxy'), type: get('proxy_type').toLowerCase() || 'http', domain: get('platform'), tags: normTags(get('tags')), notes: get('notes'), proxyLabel: '' };
      if (!row.name) row.error = 'Name is empty';
      else if (seen.has(row.name.toLowerCase())) row.error = 'Duplicate name in this file';
      else if (row.proxy) {
        if (!['http', 'https', 'socks5'].includes(row.type)) row.error = 'proxy_type must be http, https or socks5';
        else {
          const p = parseProxyString(row.proxy, row.type);
          if (!p) row.error = 'Proxy not recognised';
          else row.proxyLabel = `${p.type.toUpperCase()} ${p.host}:${p.port}`;
        }
      }
      if (!row.error) seen.add(row.name.toLowerCase());
      return row;
    });
    return { rows, ok: rows.filter((r) => !r.error).length, bad: rows.filter((r) => r.error).length };
  };

  /** Creates profiles one after another (the engine limits parallel work). rows come from importParse. */
  H['profiles:importRun'] = async ({ rows }) => {
    if (!Array.isArray(rows) || !rows.length) throw new Error('Nothing to import');
    if (rows.length > 50) throw new Error('Send at most 50 rows per call');
    const have = new Set((await am.groupListAll().catch(() => [])).map((g) => g.group_name));
    const out = [];
    for (const r of rows) {
      try {
        if (str(r.group).trim() && !have.has(str(r.group).trim())) { await am.groupCreate(str(r.group).trim()).catch(() => {}); have.add(str(r.group).trim()); }
        const res = await H['profiles:create']({ name: r.name, group: r.group, domain: r.domain, notes: r.notes, tags: r.tags, proxy: r.proxy ? { raw: r.proxy, type: r.type } : null });
        out.push({ line: r.line, ok: true, id: res.id });
      } catch (e) { out.push({ line: r.line, ok: false, error: e.message }); }
    }
    const n = out.filter((x) => x.ok).length;
    if (n) log('import', '', `${n} profile${n === 1 ? '' : 's'} from CSV`);
    return out;
  };

  /** Export keeps proxy host/port/type but never usernames or passwords. */
  H['profiles:export'] = async ({ ids } = {}) => {
    const d = await H['profiles:list']();
    const want = Array.isArray(ids) && ids.length ? new Set(ids) : null;
    const rows = [IMPORT_COLS];
    for (const p of d.profiles) {
      if (want && !want.has(p.id)) continue;
      const m = p.meta || {};
      rows.push([p.name, p.group, m.proxy ? `${m.proxy.type}://${m.proxy.host}:${m.proxy.port}` : '', m.proxy ? m.proxy.type : '', m.domain || '', (m.tags || []).join(', '), m.notes || '']);
    }
    if (rows.length === 1) throw new Error('No profiles to export');
    const path = await host.saveFile(`profiles-${new Date().toISOString().slice(0, 10)}.csv`, csv.stringify(rows));
    if (path) log('export', '', `${rows.length - 1} profiles to a file`);
    return { path, count: rows.length - 1 };
  };

  // ---------- activity log ----------
  H['log:list'] = async ({ limit } = {}) => store.data.log.slice(-Math.min(Math.max(Number(limit) || 300, 1), 1000)).reverse();
  H['log:clear'] = async () => { store.data.log = []; store.save(); return {}; };

  // ---------- bulk proxy assignment ----------
  H['profiles:assignProxy'] = async ({ ids, mode, savedIds }) => {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Nothing selected');
    if (!['same', 'rotate', 'remove'].includes(mode)) throw new Error('Unknown mode');
    const pool = Array.isArray(savedIds) ? savedIds : [];
    if (mode !== 'remove' && !pool.length) throw new Error('Choose at least one saved proxy');
    const out = [];
    for (let i = 0; i < ids.length; i++) {
      try {
        const patch = mode === 'remove' ? { proxyAction: 'remove' } : { proxyAction: 'replace', proxy: { savedId: pool[mode === 'rotate' ? i % pool.length : 0] } };
        await H['profiles:update']({ id: ids[i], patch });
        out.push({ id: ids[i], ok: true });
      } catch (e) { out.push({ id: ids[i], ok: false, error: e.message }); }
    }
    return out;
  };

  // ---------- browser control ----------
  H['browser:start'] = async ({ id }) => { await am.browserStart(id, launchArgs()); log('open', id); return {}; };
  H['browser:stop'] = async ({ id }) => { await am.browserStop(id); log('close', id); return {}; };

  H['browser:active'] = async ({ ids }) => {
    const out = {};
    let i = 0;
    const worker = async () => {
      while (i < ids.length) {
        const id = ids[i++];
        try {
          const d = await am.browserActive(id);
          out[id] = { status: d.status || 'Inactive', lifecycle: d.lifecycle || '' };
        } catch (e) {
          out[id] = { status: 'Unknown', lifecycle: '', error: e.message };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, ids.length) }, worker));
    return out;
  };

  H['cache:clear'] = async ({ ids }) => { await am.deleteCache(ids); ids.forEach((i) => log('cache', i)); return {}; };

  H['cookies:get'] = async ({ id, urls }) => {
    const d = await am.cookies(id, str(urls).trim() || undefined);
    return d.cookies || [];
  };
  H['cookies:save'] = async ({ id, cookies }) => { const p = await host.saveFile(`cookies-${id}.json`, JSON.stringify(cookies, null, 2)); if (p) log('cookies', id, 'exported to a file'); return p; };

  // ---------- groups ----------
  H['groups:create'] = async ({ name }) => {
    if (!str(name).trim()) throw new Error('Enter a group name');
    return am.groupCreate(str(name).trim());
  };

  // ---------- saved proxies (stored locally; passwords sealed with the OS keystore when available) ----------
  const publicSaved = (s) => ({ id: s.id, name: s.name, type: s.type, host: s.host, port: s.port, hasAuth: !!s.username, lastCheck: s.lastCheck || null });

  H['proxies:list'] = async () => store.data.proxies.map(publicSaved);

  H['proxies:create'] = async ({ name, raw, type }) => {
    const p = resolveProxy({ raw, type });
    if (!p) throw new Error('Enter a proxy');
    const item = store.create('proxies', {
      name: str(name).trim() || `${p.host}:${p.port}`,
      type: p.type, host: p.host, port: p.port, username: p.username, password: seal(p.password),
    });
    return publicSaved(item);
  };

  H['proxies:bulkCreate'] = async ({ text, type }) => {
    const lines = str(text).split(/\r?\n/);
    if (lines.length > 2000) throw new Error('Too many lines. Add up to 2000 at a time.');
    const t = ['http', 'https', 'socks5'].includes(type) ? type : 'http';
    const key = (p) => [p.type, p.host.toLowerCase(), p.port, p.username || ''].join('|');
    const have = new Set(store.data.proxies.map((x) => key(x)));
    let added = 0, skipped = 0;
    const invalid = [];
    lines.forEach((raw, n) => {
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const p = parseProxyString(line, t);
      if (!p) { invalid.push(n + 1); return; }
      if (have.has(key(p))) { skipped++; return; }
      have.add(key(p));
      store.create('proxies', { name: `${p.host}:${p.port}`, type: p.type, host: p.host, port: p.port, username: p.username, password: seal(p.password) });
      added++;
    });
    if (added) log('proxies', '', `${added} saved proxies added`);
    return { added, skipped, invalid };
  };

  H['proxies:delete'] = async ({ id }) => { store.remove('proxies', id); return {}; };

  H['proxies:check'] = async ({ id }) => {
    const p = resolveProxy({ savedId: id });
    const res = await checkProxy(p);
    store.update('proxies', id, { lastCheck: { ...res, at: Date.now() } });
    return res;
  };

  H['proxy:check'] = async (inp) => {
    const p = resolveProxy(inp);
    if (!p) return { ok: false, error: 'Enter a proxy first' };
    return checkProxy(p);
  };

  // ---------- settings ----------
  H['settings:get'] = async () => ({
    baseUrl: store.data.settings.baseUrl || DEFAULT_BASE,
    launchArgs: store.data.settings.launchArgs || [],
    extensions: store.data.settings.extensions || [],
    solver: { ...SOLVER_DEFAULTS, ...(store.data.settings.solver || {}) },
    version: host.version,
    dataDir: store.dir,
  });

  H['settings:set'] = async (patch) => {
    const next = {};
    if (patch.baseUrl !== undefined) next.baseUrl = normalizeBase(patch.baseUrl);
    if (patch.launchArgs !== undefined) {
      if (!Array.isArray(patch.launchArgs)) throw new Error('Launch arguments must be a list');
      next.launchArgs = patch.launchArgs.map((a) => str(a).trim()).filter(Boolean).slice(0, 50);
      if (next.launchArgs.some((a) => a.length > 500)) throw new Error('A launch argument is too long');
    }
    if (patch.extensions !== undefined) {
      if (!Array.isArray(patch.extensions)) throw new Error('Extensions must be a list');
      next.extensions = patch.extensions.map((x) => str(x).trim()).filter(Boolean).slice(0, 20);
      if (next.extensions.some((x) => x.length > 400 || x.includes(',') || x.includes('"'))) throw new Error('An extension folder path is invalid (no commas or quotes)');
    }
    if (patch.solver !== undefined) {
      const c = { ...SOLVER_DEFAULTS, ...(store.data.settings.solver || {}) };
      const q = patch.solver || {};
      for (const k of ['v2checkbox', 'v2invisible', 'v3', 'enterprise']) if (q[k] !== undefined) c[k] = !!q[k];
      if (q.mode !== undefined) { if (!['auto', 'click'].includes(q.mode)) throw new Error('Unknown solve mode'); c.mode = q.mode; }
      for (const k of ['delayMin', 'delayMax']) if (q[k] !== undefined) { const n = Number(q[k]); if (!(n >= 0 && n <= 10)) throw new Error('Delay must be 0 to 10 seconds'); c[k] = n; }
      if (c.delayMin > c.delayMax) throw new Error('Minimum delay is larger than the maximum');
      next.solver = c;
    }
    store.setSettings(next);
    return H['settings:get']();
  };

  H['app:openData'] = async () => { await host.openPath(store.dir); return {}; };

  return H;
}

module.exports = { createHandlers };
