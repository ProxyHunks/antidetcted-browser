'use strict';
/**
 * Lets you develop the UI in a normal browser (npm run dev:web) without Electron.
 * Exposes the same handlers over http://127.0.0.1:5174/invoke. Dev use only.
 */
const http = require('http');
const path = require('path');
const os = require('os');
const { Store } = require('../electron/store');
const { createHandlers } = require('../electron/handlers');
const { profiles, savedProxies } = require('./seed');

const PORT = Number(process.env.BRIDGE_PORT) || 5174;
const ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const dir = process.env.DEV_DATA || path.join(__dirname, '..', '.devdata');

const store = new Store(dir);
const host = {
  encrypt: (s) => 'plain:' + s,
  decrypt: (s) => s.replace(/^plain:/, ''),
  saveFile: async (name) => path.join(os.tmpdir(), name),
  openPath: async () => {},
  version: 'dev',
};

if (process.env.DEV_SEED === '1' && !Object.keys(store.data.meta).length) {
  for (const p of profiles) store.data.meta[p.id] = { proxy: p.proxy, runtime: p.runtime, domain: p.domain, screen: 'auto', notes: '' };
  for (const p of savedProxies) store.create('proxies', { ...p, password: host.encrypt(p.password) });
  store.flush();
}

const handlers = createHandlers({ store, host });

http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method !== 'POST' || req.url !== '/invoke' || (origin && !ORIGINS.has(origin))) { res.writeHead(404); return res.end(); }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    let out;
    try {
      const { ch, payload } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const fn = typeof ch === 'string' ? handlers[ch] : null;
      out = fn ? { ok: true, data: await fn(payload || {}) } : { ok: false, error: 'Unknown action' };
    } catch (e) { out = { ok: false, error: String((e && e.message) || e) }; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(out));
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Dev bridge on http://127.0.0.1:${PORT} (data: ${dir})`));
