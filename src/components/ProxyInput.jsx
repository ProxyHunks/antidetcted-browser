import React, { useState } from 'react';
import { invoke } from '../api.js';
import { Icon } from '../ui.jsx';

/**
 * value = { mode: 'none' | 'saved' | 'custom', savedId, raw, type }
 * allowNone=false hides "No proxy" (used when replacing a proxy).
 */
export default function ProxyInput({ value, onChange, saved, allowNone = true }) {
  const [res, setRes] = useState(null);
  const [checking, setChecking] = useState(false);
  const set = (patch) => { setRes(null); onChange({ ...value, ...patch }); };

  const selectValue = value.mode === 'saved' ? 'saved:' + value.savedId : value.mode;
  const onSelect = (v) => {
    if (v.startsWith('saved:')) set({ mode: 'saved', savedId: v.slice(6) });
    else set({ mode: v });
  };

  const check = async () => {
    setChecking(true);
    setRes(null);
    try {
      setRes(await invoke('proxy:check', value.mode === 'saved' ? { savedId: value.savedId } : { raw: value.raw, type: value.type }));
    } catch (e) {
      setRes({ ok: false, error: e.message });
    }
    setChecking(false);
  };

  return (
    <div className="stack">
      <select value={selectValue} onChange={(e) => onSelect(e.target.value)} aria-label="Proxy source">
        {allowNone && <option value="none">No proxy</option>}
        {!allowNone && value.mode === 'none' && <option value="none">Choose a proxy…</option>}
        {saved.map((s) => <option key={s.id} value={'saved:' + s.id}>{s.name} ({s.type.toUpperCase()} {s.host}:{s.port})</option>)}
        <option value="custom">Enter a proxy manually…</option>
      </select>

      {value.mode === 'custom' && (
        <div className="row">
          <select value={value.type} onChange={(e) => set({ type: e.target.value })} style={{ width: 110 }} aria-label="Proxy type">
            <option value="http">HTTP</option>
            <option value="https">HTTPS</option>
            <option value="socks5">SOCKS5</option>
          </select>
          <input
            type="text" value={value.raw} placeholder="host:port:user:pass" spellCheck={false} autoComplete="off"
            onChange={(e) => set({ raw: e.target.value })} aria-label="Proxy address"
          />
        </div>
      )}

      {(value.mode === 'custom' || value.mode === 'saved') && (
        <div className="row">
          <button type="button" className="btn sm" disabled={checking || (value.mode === 'custom' && !value.raw.trim())} onClick={check}>
            <Icon name="refresh" size={14} /> {checking ? 'Checking…' : 'Check proxy'}
          </button>
          {res && res.ok && (
            <span className="ok-text"><Icon name="check" size={15} /> Connected · {[res.city, res.countryCode].filter(Boolean).join(', ')} · {res.ms} ms · {res.ip}</span>
          )}
          {res && !res.ok && <span className="err-text">{res.error}</span>}
        </div>
      )}
    </div>
  );
}

export const emptyProxy = { mode: 'none', savedId: '', raw: '', type: 'http' };
export const toProxyPayload = (v) => (v.mode === 'saved' ? { savedId: v.savedId } : v.mode === 'custom' ? { raw: v.raw, type: v.type } : null);
