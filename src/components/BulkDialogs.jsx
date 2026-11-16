import React, { useState } from 'react';
import { invoke } from '../api.js';
import { Dialog, Icon } from '../ui.jsx';

export function TagDialog({ ids, onClose, onDone, toast }) {
  const [add, setAdd] = useState('');
  const [remove, setRemove] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { const r = await invoke('profiles:tags', { ids, add, remove }); toast(`Tags updated on ${r.changed} profile${r.changed === 1 ? '' : 's'}`, 'success'); onDone(); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Dialog title={`Tags for ${ids.length} profile${ids.length === 1 ? '' : 's'}`} onClose={onClose}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="tag-form" className="btn primary" disabled={busy || (!add.trim() && !remove.trim())}>Apply</button></>}>
      <form id="tag-form" className="stack lg" onSubmit={submit}>
        {error && <div className="banner err" role="alert"><Icon name="alert" /><span>{error}</span></div>}
        <label className="field"><span className="label">Add tags</span><input type="text" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="vip, batch-2" autoFocus /></label>
        <label className="field"><span className="label">Remove tags</span><input type="text" value={remove} onChange={(e) => setRemove(e.target.value)} placeholder="old" /></label>
        <span className="hint">Separate with commas. A profile can have up to 6 tags.</span>
      </form>
    </Dialog>
  );
}

export function AssignProxyDialog({ ids, saved, onClose, onDone, toast }) {
  const [mode, setMode] = useState(saved.length > 1 ? 'rotate' : 'same');
  const [pick, setPick] = useState(new Set(saved.length === 1 ? [saved[0].id] : []));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');

  const toggle = (id) => setPick((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = [...pick];
  const ready = mode === 'remove' || (mode === 'same' ? chosen.length === 1 : chosen.length >= 1);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      // Many profiles take a while (each is an engine call), so go in small batches to show progress.
      const results = [];
      const N = 5;
      for (let i = 0; i < ids.length; i += N) {
        const slice = ids.slice(i, i + N);
        const rot = mode === 'rotate' ? chosen.slice(i % chosen.length).concat(chosen.slice(0, i % chosen.length)) : chosen;
        results.push(...await invoke('profiles:assignProxy', { ids: slice, mode, savedIds: rot }));
        setProgress(Math.min(i + N, ids.length));
      }
      const bad = results.filter((r) => !r.ok);
      toast(bad.length ? `${results.length - bad.length} updated, ${bad.length} failed: ${bad[0].error}` : `Proxy ${mode === 'remove' ? 'removed from' : 'set on'} ${results.length} profile${results.length === 1 ? '' : 's'}`, bad.length ? 'error' : 'success');
      onDone();
    } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <Dialog title={`Set proxy for ${ids.length} profile${ids.length === 1 ? '' : 's'}`} width={620} onClose={busy ? () => {} : onClose}
      footer={<><button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" form="assign-form" className="btn primary" disabled={busy || !ready}>{busy ? `Working ${progress || 0} / ${ids.length}…` : 'Apply'}</button></>}>
      <form id="assign-form" className="stack lg" onSubmit={submit}>
        {error && <div className="banner err" role="alert"><Icon name="alert" /><span>{error}</span></div>}
        <div className="stack">
          <label className="check"><input type="radio" name="mode" checked={mode === 'same'} onChange={() => { setMode('same'); setPick(new Set(chosen.slice(0, 1))); }} /> One proxy for all selected profiles</label>
          <label className="check"><input type="radio" name="mode" checked={mode === 'rotate'} onChange={() => setMode('rotate')} /> Spread across several proxies, one per profile in turn</label>
          <label className="check"><input type="radio" name="mode" checked={mode === 'remove'} onChange={() => setMode('remove')} /> Remove the proxy</label>
        </div>
        {mode !== 'remove' && (saved.length === 0
          ? <div className="muted">No saved proxies yet. Add some on the Proxies page first.</div>
          : (
            <div className="table-scroll" style={{ maxHeight: 220 }}>
              {saved.map((s) => (
                <label className="pick-row" key={s.id}>
                  <input type={mode === 'same' ? 'radio' : 'checkbox'} name="p" checked={pick.has(s.id)} onChange={() => (mode === 'same' ? setPick(new Set([s.id])) : toggle(s.id))} />
                  <span><strong>{s.name}</strong> <span className="muted mono-sm">{s.type.toUpperCase()} {s.host}:{s.port}</span></span>
                </label>
              ))}
            </div>
          ))}
        <span className="hint">A running browser uses the new proxy the next time it starts.</span>
      </form>
    </Dialog>
  );
}
