import React, { useEffect, useMemo, useState } from 'react';
import { invoke } from '../api.js';
import { Confirm, Icon } from '../ui.jsx';

const LABEL = { create: 'Created', update: 'Edited', delete: 'Deleted', open: 'Opened', close: 'Closed', cache: 'Cache cleared', cookies: 'Cookies exported', import: 'Imported', export: 'Exported', tags: 'Tags changed', proxies: 'Proxies added' };

export default function Activity({ toast }) {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [ask, setAsk] = useState(false);

  const load = () => invoke('log:list', { limit: 500 }).then(setItems).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []); // eslint-disable-line

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (items || []).filter((e) => (!kind || e.action === kind) && (!s || `${e.name} ${e.id} ${e.detail}`.toLowerCase().includes(s)));
  }, [items, q, kind]);

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Activity</h1><p className="muted">What was done in this app, newest first. Stored only on this computer.</p></div>
        <button type="button" className="btn" disabled={!items || !items.length} onClick={() => setAsk(true)}><Icon name="trash" size={15} /> Clear log</button>
      </header>
      <div className="toolbar">
        <label className="search"><Icon name="search" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search activity" aria-label="Search activity" /></label>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter by action" style={{ width: 190 }}>
          <option value="">All actions</option>
          {Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="table" role="table" aria-label="Activity">
        <div className="tr th act" role="row"><span>When</span><span>Action</span><span>Profile</span><span>Details</span></div>
        {!items && <div className="empty">Loading…</div>}
        {items && shown.length === 0 && <div className="empty"><strong>{items.length ? 'Nothing matches' : 'No activity yet'}</strong><span>{items.length ? 'Try a different search.' : 'Opening, editing and importing profiles will show up here.'}</span></div>}
        {shown.map((e, i) => (
          <div className="tr act" role="row" key={e.t + '-' + i}>
            <span className="muted small" title={new Date(e.t).toLocaleString()}>{new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
            <span><span className={'tag ' + (e.action === 'delete' ? 'review' : 'none')}>{LABEL[e.action] || e.action}</span></span>
            <span className="cell-name"><strong>{e.name || (e.id ? e.id.slice(0, 8) : '—')}</strong></span>
            <span className="muted">{e.detail || ''}</span>
          </div>
        ))}
      </div>
      {ask && <Confirm title="Clear the activity log?" message="This only removes the history shown here. Profiles are not affected." confirmLabel="Clear log" onClose={() => setAsk(false)} onConfirm={async () => { await invoke('log:clear'); setAsk(false); load(); }} />}
    </div>
  );
}
