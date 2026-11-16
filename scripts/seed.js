'use strict';
// Demo data shared by the mock AliasMode server and the dev bridge. Not used by the real app.
const profiles = [
  { id: 'k1d0cd01', name: 'Shop-01', group: 'Shop accounts', proxy: { type: 'http', host: 'ke1.proxy.example', port: 8080, hasAuth: true }, runtime: 'default', domain: 'shop.example', last: 120 },
  { id: 'k1d0cd02', name: 'Shop-02', group: 'Shop accounts', proxy: { type: 'socks5', host: 'ke2.proxy.example', port: 1080, hasAuth: true }, runtime: 'default', domain: 'shop.example', last: 7200 },
  { id: 'k1d0cd03', name: 'Ads-01', group: 'Ad accounts', proxy: { type: 'http', host: 'ng1.proxy.example', port: 8080, hasAuth: true }, runtime: 'cloakbrowser', domain: 'ads.example', last: 86400 },
  { id: 'k1d0cd04', name: 'Ads-02', group: 'Ad accounts', proxy: { type: 'http', host: 'gh1.proxy.example', port: 8080, hasAuth: false }, runtime: 'default', domain: 'ads.example', last: 90000 },
  { id: 'k1d0cd05', name: 'Research-01', group: 'Research', proxy: { type: 'socks5', host: 'ug1.proxy.example', port: 1080, hasAuth: true }, runtime: 'firefox', domain: '', last: 259200 },
  { id: 'k1d0cd06', name: 'Research-02', group: 'Research', proxy: null, runtime: 'default', domain: '', last: 0 },
];
const savedProxies = [
  { name: 'Nairobi residential', type: 'http', host: 'ke1.proxy.example', port: 8080, username: 'user', password: 'pass' },
  { name: 'Lagos datacenter', type: 'http', host: 'ng1.proxy.example', port: 8080, username: 'user', password: 'pass' },
  { name: 'Kampala SOCKS5', type: 'socks5', host: 'ug1.proxy.example', port: 1080, username: 'user', password: 'pass' },
];
module.exports = { profiles, savedProxies };
