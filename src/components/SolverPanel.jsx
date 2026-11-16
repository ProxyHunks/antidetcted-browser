import React, { useEffect, useState } from 'react';
import { invoke } from '../api.js';
import { Toggle } from '../ui.jsx';

const TYPES = [['v2checkbox', 'v2 checkbox'], ['v2invisible', 'v2 invisible'], ['v3', 'v3 score'], ['enterprise', 'Enterprise']];

export default function SolverPanel({ toast, className }) {
  const [c, setC] = useState(null);

  useEffect(() => {
    invoke('settings:get').then((d) => setC(d.solver)).catch((e) => toast(e.message, 'error'));
  }, [toast]);

  async function save(patch) {
    const prev = c;
    setC({ ...c, ...patch });
    try { setC((await invoke('settings:set', { solver: patch })).solver); }
    catch (e) { setC(prev); toast(e.message, 'error'); }
  }

  if (!c) return <aside className={'panel ' + (className || '')}><p className="muted">Loading…</p></aside>;
  return (
    <aside className={'panel ' + (className || '')} aria-label="reCAPTCHA Solver">
      <div className="panel-head">
        <h2>reCAPTCHA Solver</h2>
        <span className="status-note"><i />Not connected</span>
      </div>
      <div className="switch-list">
        {TYPES.map(([k, label]) => (
          <div className="switch-row" key={k}><span>{label}</span><Toggle on={c[k]} label={label} onChange={(v) => save({ [k]: v })} /></div>
        ))}
      </div>
      <div className="field" style={{ marginTop: 18 }}>
        <span className="label muted">Solve mode</span>
        <div className="seg" role="radiogroup" aria-label="Solve mode">
          <button type="button" role="radio" aria-checked={c.mode === 'auto'} className={c.mode === 'auto' ? 'on' : ''} onClick={() => save({ mode: 'auto' })}>Auto</button>
          <button type="button" role="radio" aria-checked={c.mode === 'click'} className={c.mode === 'click' ? 'on' : ''} onClick={() => save({ mode: 'click' })}>On click</button>
        </div>
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <div className="row spread"><span className="label muted">Human-like delay</span><span className="small">{c.delayMin} – {c.delayMax} s</span></div>
        <label className="range"><span>Min</span><input type="range" min="0" max="10" step="0.5" value={c.delayMin} onChange={(e) => save({ delayMin: Math.min(Number(e.target.value), c.delayMax) })} aria-label="Minimum delay" /></label>
        <label className="range"><span>Max</span><input type="range" min="0" max="10" step="0.5" value={c.delayMax} onChange={(e) => save({ delayMax: Math.max(Number(e.target.value), c.delayMin) })} aria-label="Maximum delay" /></label>
      </div>
      <div className="last-solve"><span className="muted small">Last solve</span><div>No solves yet</div></div>
    </aside>
  );
}
