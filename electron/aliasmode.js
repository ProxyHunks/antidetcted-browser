'use strict';
/**
 * Client for the AliasMode Local API (https://aliasmode.com/docs/local-api/).
 * Plain HTTP on loopback, no auth. Every reply is HTTP 200 with { code, msg, data };
 * code 0 = success, -1 = failure (reason in msg).
 */
const http = require('http');

const DEFAULT_BASE = 'http://127.0.0.1:50400';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

class AliasError extends Error {
  constructor(message, code = -1) {
    super(message);
    this.name = 'AliasError';
    this.code = code;
  }
}

/** Only loopback is accepted: the API has no auth, so it must never be reached over a network. */
function normalizeBase(url) {
  let u;
  try { u = new URL(url || DEFAULT_BASE); } catch { throw new Error('That is not a valid address'); }
  if (u.protocol !== 'http:') throw new Error('The browser engine address must start with http://');
  if (!LOOPBACK.has(u.hostname)) throw new Error('For safety only 127.0.0.1 or localhost is allowed');
  return `http://${u.hostname}:${u.port || 50400}`;
}

function request(base, method, path, { query, body, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(path, normalizeBase(base));
    } catch (e) { return reject(e); }
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
      }
    }
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request(
      u,
      { method, timeout, headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {} },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let j;
          try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
          catch { return reject(new AliasError(`Unexpected reply from the browser engine (HTTP ${res.statusCode})`)); }
          if (j && j.code === 0) return resolve(j.data == null ? {} : j.data);
          reject(new AliasError((j && j.msg) || 'Request failed', j && j.code));
        });
      },
    );
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (e) => {
      if (e instanceof AliasError) return reject(e);
      if (e.code === 'ECONNREFUSED') return reject(new AliasError('The browser engine is not running. Start it and try again.', 'OFFLINE'));
      if (e.code === 'ETIMEDOUT') return reject(new AliasError('The browser engine did not answer in time.', 'TIMEOUT'));
      reject(e);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

async function pageAll(fetchPage, size = 100, cap = 100) {
  const out = [];
  for (let page = 1; page <= cap; page++) {
    const d = await fetchPage(page, size);
    const list = Array.isArray(d.list) ? d.list : [];
    out.push(...list);
    if (list.length < size) break;
  }
  return out;
}

function createClient(getBase) {
  const call = (m, p, o) => request(getBase(), m, p, o);
  return {
    status: () => call('GET', '/api/v1/status'),

    groupList: (page = 1, page_size = 100) => call('GET', '/api/v1/group/list', { query: { page, page_size } }),
    groupListAll: () => pageAll((page, size) => call('GET', '/api/v1/group/list', { query: { page, page_size: size } })),
    groupCreate: (group_name) => call('POST', '/api/v1/group/create', { body: { group_name } }),

    userList: (query) => call('GET', '/api/v1/user/list', { query }),
    userListAll: (query = {}) => pageAll((page, size) => call('GET', '/api/v1/user/list', { query: { ...query, page, page_size: size } })),
    userCreate: (body) => call('POST', '/api/v1/user/create', { body }),
    userUpdate: (body) => call('POST', '/api/v1/user/update', { body }),
    userDelete: (user_ids) => call('POST', '/api/v1/user/delete', { body: { user_ids } }),

    browserStart: (user_id, launchArgs) =>
      call('GET', '/api/v1/browser/start', {
        query: { user_id, launch_args: launchArgs && launchArgs.length ? JSON.stringify(launchArgs) : undefined },
        timeout: 120000,
      }),
    browserStop: (user_id) => call('GET', '/api/v1/browser/stop', { query: { user_id }, timeout: 60000 }),
    browserActive: (user_id) => call('GET', '/api/v1/browser/active', { query: { user_id }, timeout: 10000 }),
    cookies: (user_id, urls) => call('GET', '/api/v1/browser/cookies', { query: { user_id, urls } }),
    deleteCache: (profile_id) => call('POST', '/api/v2/browser-profile/delete-cache', { body: { profile_id } }),
  };
}

module.exports = { DEFAULT_BASE, AliasError, normalizeBase, request, createClient };
