import React, { useEffect, useState } from 'react';
import { invoke } from '../api.js';
import { Icon } from '../ui.jsx';

export default function Settings({ status, toast, refreshStatus, refresh }) {
  const [s, setS] = useState(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [args, setArgs] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    invoke('settings:get').then((d) => { setS(d); setBaseUrl(d.baseUrl); setArgs(d.launchArgs.join('\n')); }).catch((e) => toast(e.message, 'error'));
  }, [toast]);

  async function save(patch, okMsg) {
    setBusy(true);
    try {
      const d = await invoke('settings:set', patch);
      setS(d); setBaseUrl(d.baseUrl); setArgs(d.launchArgs.join('\n'));
      toast(okMsg, 'success');
      refreshStatus(); refresh();
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  }

  if (!s) return <div className="page"><p className="muted">Loading…</p></div>;

  return (
    <div className="page">
      <header className="page-head"><div><h1>Settings</h1><p className="muted">Connection and launch options</p></div></header>

      <section className="card-block">
        <h2>Browser engine connection</h2>
        <p className="muted small">The browser engine runs on this computer and must be running for profiles to open.</p>
        <div className="row" style={{ maxWidth: 520 }}>
          <input type="text" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} aria-label="Engine address" spellCheck={false} />
          <button type="button" className="btn primary" disabled={busy || baseUrl === s.baseUrl} onClick={() => save({ baseUrl }, 'Address saved')}>Save</button>
          <button type="button" className="btn" onClick={refreshStatus}><Icon name="refresh" size={14} /> Test</button>
        </div>
        <p className={'small ' + (status.online ? 'ok-text' : 'err-text')} style={{ marginTop: 8 }}>
          {status.online === null ? 'Checking…' : status.online ? 'Browser engine is running.' : status.error || 'Not connected.'}
        </p>
        <p className="hint">Default: http://127.0.0.1:50400. Only 127.0.0.1 or localhost is accepted: the API has no password, so it must never be reachable from a network.</p>
      </section>

      <section className="card-block">
        <h2>Extra launch arguments</h2>
        <p className="muted small">Passed to every browser start as <code>launch_args</code>. One argument per line, for example <code>--start-maximized</code>.</p>
        <textarea rows={4} value={args} onChange={(e) => setArgs(e.target.value)} style={{ maxWidth: 520, fontFamily: 'Consolas, monospace' }} aria-label="Launch arguments" spellCheck={false} />
        <div style={{ marginTop: 8 }}>
          <button type="button" className="btn primary" disabled={busy || args === s.launchArgs.join('\n')} onClick={() => save({ launchArgs: args.split('\n') }, 'Launch arguments saved')}>Save</button>
        </div>
      </section>

      <section className="card-block">
        <h2>About</h2>
        <p className="muted small">Version {s.version}. Local data (saved proxies, notes) is kept in:</p>
        <p className="mono-sm" style={{ wordBreak: 'break-all' }}>{s.dataDir}</p>
        <button type="button" className="btn" onClick={() => invoke('app:openData').catch((e) => toast(e.message, 'error'))}><Icon name="folder" /> Open data folder</button>
      </section>
    </div>
  );
}
