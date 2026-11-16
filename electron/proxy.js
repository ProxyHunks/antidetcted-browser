'use strict';
const http = require('http');
const { anonymizeProxy, closeAnonymizedProxy } = require('proxy-chain');

const INFO_FIELDS = 'status,message,country,countryCode,regionName,city,timezone,lat,lon,isp,query';
const DEFAULT_INFO_URL = 'http://ip-api.com/json/?fields=' + INFO_FIELDS;

/**
 * Accepts:  host:port | host:port:user:pass | user:pass@host:port | scheme://[user:pass@]host:port
 * Returns { type, host, port, username, password } or null.
 */
function parseProxyString(input, defaultType = 'http') {
  if (!input || typeof input !== 'string') return null;
  const s = input.trim();
  if (!s) return null;
  let type = defaultType, host, port, username = '', password = '';

  const scheme = /^([a-z0-9]+):\/\//i.exec(s);
  if (scheme) {
    let u;
    try { u = new URL(s); } catch { return null; }
    const sc = scheme[1].toLowerCase();
    type = sc.startsWith('socks') ? 'socks5' : sc === 'https' ? 'https' : 'http';
    host = u.hostname; port = u.port;
    username = decodeURIComponent(u.username); password = decodeURIComponent(u.password);
  } else if (s.includes('@')) {
    const at = s.lastIndexOf('@');
    const cred = s.slice(0, at), hp = s.slice(at + 1);
    const ci = cred.indexOf(':');
    username = ci >= 0 ? cred.slice(0, ci) : cred;
    password = ci >= 0 ? cred.slice(ci + 1) : '';
    [host, port] = hp.split(':');
  } else {
    const parts = s.split(':');
    if (parts.length === 2) [host, port] = parts;
    else if (parts.length === 4) [host, port, username, password] = parts;
    else return null;
  }
  const n = Number(port);
  if (!host || !Number.isInteger(n) || n < 1 || n > 65535) return null;
  return { type, host, port: n, username, password };
}

function toUrl(p) {
  const scheme = p.type === 'socks5' ? 'socks5' : p.type === 'https' ? 'https' : 'http';
  const auth = p.username ? `${encodeURIComponent(p.username)}:${encodeURIComponent(p.password || '')}@` : '';
  return `${scheme}://${auth}${p.host}:${p.port}`;
}

function describe(p) {
  return p ? `${p.type.toUpperCase()} ${p.host}:${p.port}` : 'No proxy';
}

/** Fetch geo/IP info through a local forward-proxy URL (http://127.0.0.1:port). */
function geoViaLocal(localUrl, infoUrl = process.env.AB_INFO_URL || DEFAULT_INFO_URL, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const lp = new URL(localUrl);
    const t0 = Date.now();
    const req = http.request(
      { host: lp.hostname, port: lp.port, method: 'GET', path: infoUrl, headers: { Host: new URL(infoUrl).host, Connection: 'close' }, timeout: timeoutMs },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            const j = JSON.parse(body);
            if (j.status && j.status !== 'success') return reject(new Error(j.message || 'Lookup failed'));
            resolve({
              ip: j.query, country: j.country, countryCode: j.countryCode, region: j.regionName,
              city: j.city, timezone: j.timezone, lat: j.lat, lon: j.lon, isp: j.isp, ms: Date.now() - t0,
            });
          } catch {
            reject(new Error(`Proxy answered with HTTP ${res.statusCode}, not the expected data`));
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', (e) => reject(e));
    req.end();
  });
}

/** Test a proxy object; resolves { ok, ... } and never throws. */
async function checkProxy(p) {
  let local;
  try {
    local = await anonymizeProxy(toUrl(p));
    const geo = await geoViaLocal(local);
    return { ok: true, ...geo };
  } catch (e) {
    return { ok: false, error: String(e.message || e).slice(0, 200) };
  } finally {
    if (local) closeAnonymizedProxy(local, true).catch(() => {});
  }
}

module.exports = { parseProxyString, toUrl, describe, geoViaLocal, checkProxy, anonymizeProxy, closeAnonymizedProxy };
