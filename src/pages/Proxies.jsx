import React, { useState } from 'react';
import { invoke } from '../api.js';
import { Dialog, Confirm, Icon } from '../ui.jsx';

function AddMany({ onClose, onDone, toast }) {
  const [text, setText] = useState('');
  const [type, setType] = useState('http');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const count = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await invoke('proxies:bulkCreate', { text, type });
      const bits = [`${r.added} added`, r.skipped && `${r.skipped} already saved`, r.invalid.length && `${r.invalid.length} not recognised (lines ${r.invalid.slice(0, 8).join(', ')}${r.invalid.length > 8 ? '…' : ''})`].filter(Boolean);
      toast(bits.join(', '), r.invalid.length || !r.added ? 'error' : 'success');
      if (r.added || !r.invalid.length) onDone(); else setBusy(false);
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Dialog title="Add many proxies" width={620} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="many-form" className="btn primary" disabled={busy || !count}>{busy ? 'Saving…' : `Save ${count} prox${count === 1 ? 'y' : 'ies'}`}</button></>}>
      <form id="many-form" className="stack lg" onSubmit={save}>
        {error && <div className="banner err" role="alert"><Icon name="alert" /><span>{error}</span></div>}
        <div className="row"><span className="label">Type for lines without one</span><select value={type} onChange={(e) => setType(e.target.value)} style={{ width: 120 }} aria-label="Default proxy type"><option value="http">HTTP</option><option value="https">HTTPS</option><option value="socks5">SOCKS5</option></select></div>
        <label className="field"><span className="label">Paste one proxy per line</span>
          <textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={'host:port:user:pass\nuser:pass@host:port\nsocks5://user:pass@host:port'} spellCheck={false} style={{ fontFamily: 'Consolas, monospace' }} autoFocus />
          <span className="hint">Duplicates are skipped. Lines starting with # are ignored. Up to 2000 lines.</span></label>
      </form>
    </Dialog>
  );
}

function lastCheckText(c) {
  if (!c) return <span className="muted">Not checked</span>;
  if (c.ok) return <span className="ok-text">{[c.city, c.countryCode].filter(Boolean).join(', ')} · {c.ms} ms</span>;
  return <span className="err-text" title={c.error}>Failed: {c.error}</span>;
}

function AddProxy({ onClose, onDone, toast }) {
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [type, setType] = useState('http');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');

  async function check() {
    setBusy(true); setRes(null);
    try { setRes(await invoke('proxy:check', { raw, type })); } catch (e) { setRes({ ok: false, error: e.message }); }
    setBusy(false);
  }
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await invoke('proxies:create', { name, raw, type }); toast('Proxy saved', 'success'); onDone(); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <Dialog title="Add proxy" onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="proxy-form" className="btn primary" disabled={busy || !raw.trim()}>Save proxy</button></>}>
      <form id="proxy-form" className="stack lg" onSubmit={save}>
        {error && <div className="banner err" role="alert"><Icon name="alert" /><span>{error}</span></div>}
        <label className="field"><span className="label">Name (optional)</span><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nairobi residential" autoFocus /></label>
        <div className="field">
          <span className="label">Proxy</span>
          <div className="row">
            <select value={type} onChange={(e) => setType(e.target.value)} style={{ width: 110 }} aria-label="Proxy type">
              <option value="http">HTTP</option><option value="https">HTTPS</option><option value="socks5">SOCKS5</option>
            </select>
            <input type="text" value={raw} onChange={(e) => { setRaw(e.target.value); setRes(null); }} placeholder="host:port:user:pass" spellCheck={false} autoComplete="off" aria-label="Proxy address" />
          </div>
          <span className="hint">Also accepts user:pass@host:port and socks5://user:pass@host:port</span>
        </div>
        <div className="row">
          <button type="button" className="btn sm" disabled={busy || !raw.trim()} onClick={check}><Icon name="refresh" size={14} /> {busy ? 'Working…' : 'Check proxy'}</button>
          {res && res.ok && <span className="ok-text"><Icon name="check" size={15} /> Connected · {[res.city, res.countryCode].filter(Boolean).join(', ')} · {res.ms} ms · {res.ip}</span>}
          {res && !res.ok && <span className="err-text">{res.error}</span>}
        </div>
      </form>
    </Dialog>
  );
}

export default function Proxies({ saved, refreshSaved, toast }) {
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState({});
  const [del, setDel] = useState(null);
  const [many, setMany] = useState(false);
  const [allProg, setAllProg] = useState(null);

  async function check(p) {
    setChecking((c) => ({ ...c, [p.id]: true }));
    try { await invoke('proxies:check', { id: p.id }); } catch (e) { toast(e.message, 'error'); }
    setChecking((c) => ({ ...c, [p.id]: false }));
    refreshSaved();
  }

  // Test every saved proxy, three at a time.
  async function checkAll() {
    const todo = [...saved];
    let done = 0, ok = 0;
    setAllProg({ done: 0, total: todo.length });
    const worker = async () => {
      while (todo.length) {
        const p = todo.shift();
        try { const r = await invoke('proxies:check', { id: p.id }); if (r.ok) ok++; } catch { /* counted as failed */ }
        done++; setAllProg({ done, total: saved.length });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setAllProg(null);
    refreshSaved();
    toast(`${ok} of ${saved.length} proxies working`, ok === saved.length ? 'success' : 'error');
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Proxies</h1><p className="muted">Saved proxies you can pick when creating a profile. Passwords are encrypted with your Windows account.</p></div>
        <div className="head-actions">
          <button type="button" className="btn" disabled={!saved.length || !!allProg} onClick={checkAll}><Icon name="refresh" size={14} /> {allProg ? `Checking ${allProg.done} / ${allProg.total}…` : 'Check all'}</button>
          <button type="button" className="btn" onClick={() => setMany(true)}><Icon name="list" size={15} /> Add many</button>
          <button type="button" className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" /> Add proxy</button>
        </div>
      </header>

      <div className="table" role="table" aria-label="Saved proxies">
        <div className="tr th proxies" role="row"><span>Name</span><span>Address</span><span>Login</span><span>Last check</span><span /></div>
        {saved.length === 0 && (
          <div className="empty"><strong>No saved proxies</strong><span>Add one here, or enter a proxy directly when you create a profile.</span></div>
        )}
        {saved.map((p) => (
          <div className="tr proxies" role="row" key={p.id}>
            <span className="cell-name"><strong>{p.name}</strong></span>
            <span className="mono-sm">{p.type.toUpperCase()} {p.host}:{p.port}</span>
            <span>{p.hasAuth ? 'Yes' : 'No'}</span>
            <span>{lastCheckText(p.lastCheck)}</span>
            <span className="actions">
              <button type="button" className="btn sm" disabled={checking[p.id]} onClick={() => check(p)}>{checking[p.id] ? 'Checking…' : 'Check'}</button>
              <button type="button" className="icon-btn danger" aria-label={`Delete ${p.name}`} onClick={() => setDel(p)}><Icon name="trash" /></button>
            </span>
          </div>
        ))}
      </div>
      <p className="hint" style={{ marginTop: 12 }}>Deleting a saved proxy here does not change profiles that already use it.</p>

      {many && <AddMany toast={toast} onClose={() => setMany(false)} onDone={() => { setMany(false); refreshSaved(); }} />}
      {adding && <AddProxy toast={toast} onClose={() => setAdding(false)} onDone={() => { setAdding(false); refreshSaved(); }} />}
      {del && (
        <Confirm title="Delete this proxy?" message={`"${del.name}" is removed from this app. Profiles already using it keep working.`} confirmLabel="Delete proxy"
          onClose={() => setDel(null)}
          onConfirm={async () => { await invoke('proxies:delete', { id: del.id }); setDel(null); refreshSaved(); toast('Proxy deleted', 'success'); }} />
      )}
    </div>
  );
}
