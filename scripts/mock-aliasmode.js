'use strict';
/**
 * A stand-in for the AliasMode Local API, built from https://aliasmode.com/docs/local-api/.
 * Lets you run and test this app without AliasMode installed. Run:  npm run mock
 * It is NOT AliasMode: no real browsers are started.
 */
const http = require('http');
const crypto = require('crypto');
const { profiles: SEED } = require('./seed');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);

function startMock({ port = 50400, seed = false, startDelay = 600, stopDelay = 300 } = {}) {
  const state = {
    groups: new Set(),
    profiles: new Map(),
    active: new Map(), // id -> lifecycle
    lockedIds: new Set(),
    serial: 0,
    calls: [],
  };

  function addProfile(id, p) {
    state.profiles.set(id, {
      user_id: id,
      name: p.name || id,
      group_id: p.group_id || '',
      serial_number: String(++state.serial),
      created_time: p.created_time || now(),
      last_open_time: p.last_open_time || 0,
      fp_verdict: p.fp_verdict || (state.serial % 5 === 4 ? 'review' : 'pass'),
      fp_captured_at: '',
      username: p.username || '', password: p.password || '', email: p.email || '',
      email_password: p.email_password || '', fakey: p.fakey || '',
      proxy: p.proxy || null,
      engine: p.engine || 'chromium',
      chromium_runtime: p.chromium_runtime || '',
      screen_resolution: p.screen_resolution || '',
      domain_name: p.domain_name || '',
    });
    if (p.group_id) state.groups.add(p.group_id);
  }

  if (seed) {
    SEED.forEach((s, i) => addProfile(s.id, {
      name: s.name, group_id: s.group,
      created_time: now() - 86400 * (10 - i),
      last_open_time: s.last ? now() - s.last : 0,
      engine: s.runtime === 'firefox' ? 'firefox' : 'chromium',
      chromium_runtime: s.runtime === 'cloakbrowser' ? 'cloakbrowser' : '',
    }));
    state.groups.add('Research');
  }

  const ok = (data = {}) => ({ code: 0, msg: 'success', data });
  const fail = (msg) => ({ code: -1, msg });
  const pageOf = (arr, q) => {
    const page = Math.max(1, parseInt(q.get('page'), 10) || 1);
    const size = Math.max(1, parseInt(q.get('page_size'), 10) || 100);
    return { list: arr.slice((page - 1) * size, page * size), page, page_size: size };
  };
  const wsFor = (id) => ({ puppeteer: `ws://127.0.0.1:53211/devtools/browser/${id}-mock`, selenium: '' });

  async function route(method, path, q, body) {
    const needBody = () => { if (body === undefined) throw new Error('invalid JSON body'); return body; };
    const uid = () => q.get('user_id');

    switch (path) {
      case '/status':
      case '/api/v1/status':
        return ok(path === '/api/v1/status'
          ? { admission: { limit: 4, inFlight: [...state.active.values()].filter((l) => l === 'starting').length, queued: 0 } }
          : {});

      case '/api/v1/group/list': {
        if (method !== 'GET') return fail('unknown route');
        const names = [...new Set([...state.groups, ...[...state.profiles.values()].map((p) => p.group_id).filter(Boolean)])].sort();
        return ok(pageOf(names.map((n) => ({ group_id: n, group_name: n })), q));
      }
      case '/api/v1/group/create': {
        if (method !== 'POST') return fail('unknown route');
        const b = needBody();
        const name = typeof b.group_name === 'string' ? b.group_name.trim() : '';
        if (!name) return fail('missing group_name');
        state.groups.add(name);
        return ok({ group_id: name });
      }

      case '/api/v1/user/list': {
        if (method !== 'GET') return fail('unknown route');
        let arr = [...state.profiles.values()];
        if (q.has('group_id')) {
          const g = q.get('group_id');
          arr = arr.filter((p) => (g === '0' || g === '' ? !p.group_id : p.group_id === g));
        }
        try {
          const s = JSON.parse(q.get('user_sort') || '');
          const [[key, dir]] = Object.entries(s);
          if (key === 'created_time' || key === 'last_open_time') arr.sort((a, b) => (dir === 'desc' ? b[key] - a[key] : a[key] - b[key]));
        } catch { /* malformed sort keeps insertion order */ }
        return ok(pageOf(arr.map((p) => ({
          user_id: p.user_id, name: p.name, group_id: p.group_id || '0', serial_number: p.serial_number,
          created_time: p.created_time, last_open_time: p.last_open_time, fp_verdict: p.fp_verdict, fp_captured_at: p.fp_captured_at,
        })), q));
      }

      case '/api/v1/user/create': {
        if (method !== 'POST') return fail('unknown route');
        const b = needBody();
        if (b.engine !== undefined && !['chromium', 'firefox'].includes(b.engine)) return fail('invalid engine');
        if (b.chromium_runtime !== undefined && !['aliasmode', 'cloakbrowser'].includes(b.chromium_runtime)) return fail('invalid chromium_runtime');
        const cfg = b.user_proxy_config;
        const proxy = cfg && typeof cfg.proxy_host === 'string' && cfg.proxy_host ? cfg : null;
        const id = 'k' + crypto.randomBytes(4).toString('hex').slice(0, 7);
        addProfile(id, {
          name: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : id,
          group_id: b.group_id && b.group_id !== '0' ? String(b.group_id) : '',
          username: b.username, password: b.password, email: b.email,
          email_password: b.email_password || b.emailPassword, fakey: b.fakey || b.twofa,
          proxy, engine: b.engine || (b.chromium_runtime ? 'chromium' : 'chromium'),
          chromium_runtime: b.chromium_runtime, screen_resolution: b.fingerprint_config && b.fingerprint_config.screen_resolution,
          domain_name: b.domain_name,
        });
        return ok({ id });
      }

      case '/api/v1/user/update': {
        if (method !== 'POST') return fail('unknown route');
        const b = needBody();
        if (!b.user_id) return fail('missing user_id');
        const p = state.profiles.get(b.user_id);
        if (!p) return fail('no such profile: ' + b.user_id);
        let changed = 0;
        if (b.name !== undefined) {
          if (typeof b.name !== 'string' || !b.name.trim()) return fail('name must be a non-empty string');
          p.name = b.name.trim(); changed++;
        }
        for (const [k, key] of [['username', 'username'], ['password', 'password'], ['email', 'email'], ['email_password', 'email_password'], ['emailPassword', 'email_password'], ['fakey', 'fakey'], ['twofa', 'fakey']]) {
          if (typeof b[k] === 'string') { p[key] = b[k]; changed++; }
        }
        if (b.user_proxy_config) {
          const c = b.user_proxy_config;
          if (c.proxy_soft === 'no_proxy') p.proxy = null;
          else if (!c.proxy_host || !c.proxy_port) return fail('invalid proxy: proxy_host and proxy_port are required');
          else p.proxy = c;
          changed++;
        }
        if (!changed) return fail('nothing to update: send name, account fields or user_proxy_config');
        return ok();
      }

      case '/api/v1/user/delete': {
        if (method !== 'POST') return fail('unknown route');
        const b = needBody();
        let deleted = 0; const locked = [];
        for (const id of Array.isArray(b.user_ids) ? b.user_ids : []) {
          if (!state.profiles.has(id)) continue;
          if (state.lockedIds.has(id)) { locked.push(id); continue; }
          state.active.delete(id); state.profiles.delete(id); deleted++;
        }
        return ok({ deleted, locked });
      }

      case '/api/v1/browser/start': {
        if (!uid()) return fail('missing user_id');
        const p = state.profiles.get(uid());
        if (!p) return fail('no such profile: ' + uid());
        if (state.active.get(uid()) === 'running') return ok({ ws: wsFor(uid()), debug_port: '53211', webdriver: '' });
        state.active.set(uid(), 'starting');
        await sleep(startDelay);
        state.active.set(uid(), 'running');
        p.last_open_time = now();
        return ok({ ws: wsFor(uid()), debug_port: '53211', webdriver: '' });
      }
      case '/api/v1/browser/stop': {
        if (!uid()) return fail('missing user_id');
        if (state.active.has(uid())) { state.active.set(uid(), 'stopping'); await sleep(stopDelay); state.active.delete(uid()); }
        return ok();
      }
      case '/api/v1/browser/active': {
        if (!uid()) return fail('missing user_id');
        const l = state.active.get(uid());
        if (!l) return ok({ status: 'Inactive' });
        return ok(l === 'running' ? { status: 'Active', lifecycle: 'running', ws: wsFor(uid()) } : { status: 'Active', lifecycle: l });
      }
      case '/api/v1/browser/cookies': {
        if (!uid()) return fail('missing user_id');
        if (!state.profiles.has(uid())) return fail('no such profile: ' + uid());
        if (state.active.get(uid()) !== 'running') return fail('profile not running: ' + uid());
        const urls = (q.get('urls') || 'https://x.com,https://twitter.com').split(',');
        return ok({ cookies: urls.map((u, i) => ({ name: 'session_' + i, value: 'MOCK_VALUE', domain: '.' + new URL(u).hostname, path: '/', httpOnly: true, secure: true, expires: 4070908800, sameSite: 'None' })) });
      }
      case '/api/v2/browser-profile/delete-cache': {
        if (method !== 'POST') return fail('unknown route');
        return ok();
      }
      default:
        return fail('unknown route');
    }
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const u = new URL(req.url, 'http://127.0.0.1');
      let body;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw) { try { body = JSON.parse(raw); } catch { body = undefined; } } else body = undefined;
      state.calls.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body });
      let out;
      try { out = await route(req.method, u.pathname, u.searchParams, body); }
      catch (e) { out = fail(e.message); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve({ server, state, port: server.address().port, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

module.exports = { startMock };

if (require.main === module) {
  startMock({ port: Number(process.env.PORT) || 50400, seed: true }).then((m) => {
    console.log(`Mock AliasMode Local API on http://127.0.0.1:${m.port}  (demo data loaded; not the real AliasMode)`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
