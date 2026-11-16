'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** Tiny JSON-file store. Atomic writes, debounced. No native modules. */
class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'data.json');
    // meta: extra info we keep per AliasMode profile id (the Local API list does not return it)
    this.data = { meta: {}, proxies: [], settings: {}, log: [] };
    this.timer = null;
    fs.mkdirSync(dir, { recursive: true });
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = {
        meta: raw.meta || {},
        proxies: raw.proxies || [],
        settings: raw.settings || {},
        log: Array.isArray(raw.log) ? raw.log : [],
      };
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // Keep a copy of a corrupt file instead of silently overwriting it.
        try { fs.copyFileSync(this.file, this.file + '.corrupt-' + Date.now()); } catch {}
      }
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 150);
  }

  flush() {
    clearTimeout(this.timer);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  list(kind) { return this.data[kind]; }
  get(kind, id) { return this.data[kind].find((x) => x.id === id) || null; }

  create(kind, obj) {
    const item = { ...obj, id: crypto.randomUUID(), createdAt: Date.now() };
    this.data[kind].push(item);
    this.save();
    return item;
  }

  update(kind, id, patch) {
    const item = this.get(kind, id);
    if (!item) throw new Error('Not found');
    Object.assign(item, patch, { id: item.id });
    this.save();
    return item;
  }

  remove(kind, id) {
    const i = this.data[kind].findIndex((x) => x.id === id);
    if (i >= 0) this.data[kind].splice(i, 1);
    this.save();
  }

  /** Activity log: newest last, capped so the file cannot grow forever. */
  addLog(entry) {
    this.data.log.push({ t: Date.now(), ...entry });
    if (this.data.log.length > 1000) this.data.log.splice(0, this.data.log.length - 1000);
    this.save();
  }

  setSettings(patch) {
    Object.assign(this.data.settings, patch);
    this.save();
    return this.data.settings;
  }
}

module.exports = { Store };
