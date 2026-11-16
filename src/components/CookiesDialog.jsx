import React, { useState } from 'react';
import { invoke } from '../api.js';
import { Dialog, Icon } from '../ui.jsx';

export default function CookiesDialog({ profile, onClose, toast }) {
  const [urls, setUrls] = useState('');
  const [cookies, setCookies] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setBusy(true);
    setError('');
    try { setCookies(await invoke('cookies:get', { id: profile.id, urls })); }
    catch (e) { setError(e.message); setCookies(null); }
    setBusy(false);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(JSON.stringify(cookies, null, 2)); toast('Cookies copied to the clipboard', 'success'); }
    catch { toast('Could not copy. Use Save file instead.', 'error'); }
  }

  async function save() {
    try {
      const p = await invoke('cookies:save', { id: profile.id, cookies });
      if (p) toast('Saved to ' + p, 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  return (
    <Dialog title={`Cookies · ${profile.name}`} width={680} onClose={onClose}
      footer={cookies && cookies.length > 0 ? (
        <>
          <button type="button" className="btn" onClick={copy}><Icon name="copy" /> Copy JSON</button>
          <button type="button" className="btn primary" onClick={save}><Icon name="download" /> Save file…</button>
        </>
      ) : <button type="button" className="btn" onClick={onClose}>Close</button>}
    >
      <div className="stack lg">
        <div className="banner warn"><Icon name="alert" /><span>Cookie values are login credentials. The list below hides them, but Copy and Save include them. Never share the file.</span></div>
        <div className="row">
          <input type="text" value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://example.com, https://other.example (blank = default)" aria-label="URLs" spellCheck={false} />
          <button type="button" className="btn primary" onClick={load} disabled={busy}>{busy ? 'Loading…' : 'Load cookies'}</button>
        </div>
        <div className="hint" style={{ marginTop: -8 }}>The browser for this profile must be open.</div>
        {error && <div className="banner err" role="alert"><Icon name="alert" /><span>{error}</span></div>}
        {cookies && cookies.length === 0 && <div className="muted">No cookies returned.</div>}
        {cookies && cookies.length > 0 && (
          <div className="table-scroll">
            <table className="mini">
              <thead><tr><th>Name</th><th>Domain</th><th>Path</th><th>Flags</th></tr></thead>
              <tbody>
                {cookies.slice(0, 300).map((c, i) => (
                  <tr key={i}>
                    <td>{c.name}</td><td>{c.domain}</td><td>{c.path}</td>
                    <td>{[c.secure && 'Secure', c.httpOnly && 'HttpOnly'].filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {cookies.length > 300 && <div className="muted small" style={{ padding: 8 }}>Showing 300 of {cookies.length}. Copy and Save include all.</div>}
          </div>
        )}
      </div>
    </Dialog>
  );
}
