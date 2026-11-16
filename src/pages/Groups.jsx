import React, { useState } from 'react';
import { invoke } from '../api.js';
import { Icon } from '../ui.jsx';

export default function Groups({ data, toast, refresh, status, onOpenGroup }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const counts = {};
  data.profiles.forEach((p) => { if (p.group) counts[p.group] = (counts[p.group] || 0) + 1; });
  const ungrouped = data.profiles.filter((p) => !p.group).length;

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await invoke('groups:create', { name });
      toast(`Group "${name.trim()}" created`, 'success');
      setName('');
      refresh();
    } catch (err) { toast(err.message, 'error'); }
    setBusy(false);
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Groups</h1><p className="muted">Organise profiles. Pick a group when you create a profile.</p></div>
      </header>

      <form className="toolbar" onSubmit={create}>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="New group name" aria-label="New group name" style={{ width: 280 }} maxLength={80} />
        <button type="submit" className="btn primary" disabled={busy || !name.trim() || status.online === false}><Icon name="plus" /> Create group</button>
      </form>

      <div className="table" role="table" aria-label="Groups">
        <div className="tr th groups" role="row"><span>Group</span><span>Profiles</span><span /></div>
        {data.groups.map((g) => (
          <div className="tr groups" role="row" key={g}>
            <span className="cell-name"><strong>{g}</strong></span>
            <span>{counts[g] || 0}</span>
            <span className="actions"><button type="button" className="btn sm" onClick={() => onOpenGroup(g)}>View profiles</button></span>
          </div>
        ))}
        <div className="tr groups" role="row">
          <span className="cell-name"><strong className="muted">No group</strong></span>
          <span>{ungrouped}</span>
          <span />
        </div>
      </div>
      <p className="hint" style={{ marginTop: 12 }}>Groups can be created here. Renaming and deleting groups is not supported yet.</p>
    </div>
  );
}
