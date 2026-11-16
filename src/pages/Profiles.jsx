import React, { useMemo, useState } from 'react';
import { invoke } from '../api.js';
import { Icon, Confirm, Menu, MenuItem, ago, proxyText, TagChips } from '../ui.jsx';
import ProfileDialog from '../components/ProfileDialog.jsx';
import CookiesDialog from '../components/CookiesDialog.jsx';
import SolverPanel from '../components/SolverPanel.jsx';
import ImportDialog from '../components/ImportDialog.jsx';
import { TagDialog, AssignProxyDialog } from '../components/BulkDialogs.jsx';
import { Toggle } from '../ui.jsx';

function stateOf(id, active, busy) {
  if (busy[id]) return busy[id];
  const a = active[id];
  if (!a || a.status !== 'Active') return 'idle';
  if (a.lifecycle === 'starting') return 'starting';
  if (a.lifecycle === 'stopping') return 'stopping';
  if (a.lifecycle && a.lifecycle !== 'running') return 'uncertain';
  return 'running';
}

function fp(v) {
  if (!v) return ['none', 'Not checked'];
  return /pass|ok|good|valid/i.test(v) ? ['ok', 'Passing'] : ['review', 'Review'];
}

const STATE_LABEL = { running: 'Running', starting: 'Starting…', stopping: 'Stopping…', uncertain: 'Check state', idle: 'Idle' };

export default function Profiles({ data, active, status, toast, refresh, refreshActive, saved, loaded, listError, groupFilter, setGroupFilter }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(new Set());
  const [busy, setBusy] = useState({});
  const [dialog, setDialog] = useState(null); // { mode, profile }
  const [cookiesFor, setCookiesFor] = useState(null);
  const [confirm, setConfirm] = useState(null); // ids to delete
  const [importing, setImporting] = useState(false);
  const [assign, setAssign] = useState(null); // ids
  const [tagIds, setTagIds] = useState(null);
  const [tagFilter, setTagFilter] = useState('');

  const { profiles, groups } = data;
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return profiles.filter((p) => (!groupFilter || p.group === groupFilter) && (!tagFilter || (p.meta && (p.meta.tags || []).includes(tagFilter))) && (!s || [p.name, p.group, p.id, p.serial, p.meta && p.meta.domain, p.meta && (p.meta.tags || []).join(' ')].some((v) => String(v || '').toLowerCase().includes(s))));
  }, [profiles, q, groupFilter, tagFilter]);
  const allTags = useMemo(() => [...new Set(profiles.flatMap((p) => (p.meta && p.meta.tags) || []))].sort((a, b) => a.localeCompare(b)), [profiles]);
  async function exportCsv() {
    try {
      const r = await invoke('profiles:export', { ids: selIds });
      if (r && r.path) toast(`${r.count} profile${r.count === 1 ? '' : 's'} exported to ${r.path}`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  const runningCount = profiles.filter((p) => stateOf(p.id, active, {}) === 'running').length;
  const allSelected = list.length > 0 && list.every((p) => sel.has(p.id));
  const selIds = [...sel].filter((id) => profiles.some((p) => p.id === id));

  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSel(allSelected ? new Set() : new Set(list.map((p) => p.id)));
  const setBusyFor = (id, v) => setBusy((b) => { const n = { ...b }; if (v) n[id] = v; else delete n[id]; return n; });

  async function openOne(p, quiet) {
    setBusyFor(p.id, 'starting');
    try { await invoke('browser:start', { id: p.id }); if (!quiet) toast(`${p.name} is open`, 'success'); return true; }
    catch (e) { toast(`${p.name}: ${e.message}`, 'error'); return false; }
    finally { setBusyFor(p.id, null); refreshActive(); refresh(); }
  }
  async function closeOne(p, quiet) {
    setBusyFor(p.id, 'stopping');
    try { await invoke('browser:stop', { id: p.id }); if (!quiet) toast(`${p.name} closed`, 'success'); return true; }
    catch (e) { toast(`${p.name}: ${e.message}`, 'error'); return false; }
    finally { setBusyFor(p.id, null); refreshActive(); }
  }
  async function clearCache(ids) {
    try { await invoke('cache:clear', { ids }); toast(ids.length === 1 ? 'Cache cleared' : `Cache cleared for ${ids.length} profiles`, 'success'); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function doDelete(ids) {
    try {
      const r = await invoke('profiles:delete', { ids });
      if (r.locked.length) toast(`${r.deleted} deleted. ${r.locked.length} could not be deleted because their browser would not stop.`, 'error');
      else toast(`${r.deleted} deleted`, 'success');
      setSel(new Set());
      setConfirm(null);
      refresh();
    } catch (e) { toast(e.message, 'error'); setConfirm(null); }
  }
  // The engine limits how many browsers start at once, so bulk actions go one after another.
  async function bulk(kind) {
    const rows = profiles.filter((p) => sel.has(p.id));
    let ok = 0;
    for (const p of rows) {
      const state = stateOf(p.id, active, {});
      if (kind === 'open' && state === 'idle') ok += (await openOne(p, true)) ? 1 : 0;
      if (kind === 'close' && state === 'running') ok += (await closeOne(p, true)) ? 1 : 0;
    }
    toast(`${kind === 'open' ? 'Opened' : 'Closed'} ${ok} profile${ok === 1 ? '' : 's'}`, ok ? 'success' : 'info');
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Profiles</h1>
          <p className="muted">{profiles.length} profile{profiles.length === 1 ? '' : 's'} · {runningCount} running</p>
        </div>
        <div className="head-actions">
          <label className="search">
            <Icon name="search" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search profiles" aria-label="Search profiles" />
          </label>
          <button type="button" className="btn" disabled={status.online === false} onClick={() => setImporting(true)}><Icon name="upload" size={16} /> Import</button>
          <button type="button" className="btn" disabled={profiles.length === 0} onClick={exportCsv} title={selIds.length ? 'Export the selected profiles' : 'Export all profiles'}><Icon name="download" size={16} /> Export</button>
          <button type="button" className="btn primary" disabled={status.online === false} onClick={() => setDialog({ mode: 'create' })}>
            <Icon name="plus" /> New profile
          </button>
        </div>
      </header>

      <div className="stats">
        <div className="stat"><span>Running browsers</span><strong>{runningCount} <small>of {profiles.length}</small></strong></div>
        <div className="stat"><span>Solved today</span><strong className="dim">—</strong></div>
        <div className="stat"><span>Success rate</span><strong className="dim">—</strong></div>
        <div className="stat"><span>Avg solve time</span><strong className="dim">—</strong></div>
      </div>

      <div className="split">
      <div className="split-main">
      <div className="toolbar">
        <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Filter by group" style={{ width: 190 }}>
          <option value="">All groups</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        {allTags.length > 0 && (
          <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Filter by tag" style={{ width: 160 }}>
            <option value="">All tags</option>
            {allTags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
        <div className="spacer" />
        {selIds.length > 0 && (
          <div className="bulk" role="group" aria-label="Actions for selected profiles">
            <span>{selIds.length} selected</span>
            <button type="button" className="btn sm" onClick={() => bulk('open')}><Icon name="play" size={13} /> Open</button>
            <button type="button" className="btn sm" onClick={() => bulk('close')}><Icon name="stop" size={13} /> Close</button>
            <button type="button" className="btn sm" onClick={() => setAssign(selIds)}><Icon name="globe" size={14} /> Set proxy</button>
            <button type="button" className="btn sm" onClick={() => setTagIds(selIds)}><Icon name="tag" size={14} /> Tag</button>
            <button type="button" className="btn sm" onClick={() => clearCache(selIds)}><Icon name="broom" size={14} /> Clear cache</button>
            <button type="button" className="btn sm danger-o" onClick={() => setConfirm(selIds)}><Icon name="trash" size={14} /> Delete</button>
          </div>
        )}
      </div>

      <div className="table" role="table" aria-label="Profiles">
        <div className="tr th" role="row">
          <span role="columnheader"><input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" /></span>
          <span role="columnheader">Profile</span>
          <span role="columnheader">Proxy</span>
          <span role="columnheader">Fingerprint</span>
          <span role="columnheader">Solver</span>
          <span role="columnheader">Status</span>
          <span role="columnheader" />
        </div>

        {!loaded && <div className="empty">Loading…</div>}
        {loaded && listError && profiles.length === 0 && <div className="empty">{status.online === false ? 'Waiting for the browser engine…' : listError}</div>}
        {loaded && !listError && profiles.length === 0 && (
          <div className="empty">
            <strong>No profiles yet</strong>
            <span>Create your first profile to open an isolated browser with its own proxy.</span>
            <button type="button" className="btn primary" onClick={() => setDialog({ mode: 'create' })}><Icon name="plus" /> New profile</button>
          </div>
        )}
        {loaded && profiles.length > 0 && list.length === 0 && <div className="empty">No profiles match.</div>}

        {list.map((p) => {
          const st = stateOf(p.id, active, busy);
          const m = p.meta;
          return (
            <div className={'tr' + (sel.has(p.id) ? ' selected' : '')} role="row" key={p.id}>
              <span role="cell"><input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.name}`} /></span>
              <span role="cell" className="cell-name">
                <strong title={m && m.notes ? m.notes : undefined}>{p.name}</strong>
                <TagChips tags={m && m.tags} />
                <small title={p.lastOpen ? `Last opened ${ago(p.lastOpen)}` : 'Never opened'}>{p.group || 'No group'}</small>
              </span>
              <span role="cell" className="mono-sm" title={m ? undefined : 'Created outside this app, so its proxy is not shown here'}>
                {m ? (m.proxy ? proxyText(m.proxy) : 'No proxy') : '—'}
              </span>
              <span role="cell">{(() => { const [k, t] = fp(p.fpVerdict); return <span className={'tag ' + k}>{t}</span>; })()}</span>
              <span role="cell"><Toggle on={p.solver} label={`Solver for ${p.name}`} onChange={async (v) => { try { await invoke('profiles:solver', { id: p.id, enabled: v }); refresh(); } catch (e) { toast(e.message, 'error'); } }} /></span>
              <span role="cell"><span className={'pill ' + st}><i />{STATE_LABEL[st]}</span></span>
              <span role="cell" className="actions">
                {st === 'running' || st === 'uncertain'
                  ? <button type="button" className="btn sm danger-o" onClick={() => closeOne(p)}>Close</button>
                  : <button type="button" className="btn sm primary" disabled={st !== 'idle' || status.online === false} onClick={() => openOne(p)}>Open</button>}
                <Menu label={`More actions for ${p.name}`}>
                  <MenuItem icon="edit" onClick={() => setDialog({ mode: 'edit', profile: p })}>Edit</MenuItem>
                  <MenuItem icon="cookie" onClick={() => setCookiesFor(p)}>Cookies</MenuItem>
                  <MenuItem icon="broom" onClick={() => clearCache([p.id])}>Clear cache</MenuItem>
                  <MenuItem icon="trash" danger onClick={() => setConfirm([p.id])}>Delete</MenuItem>
                </Menu>
              </span>
            </div>
          );
        })}
      </div>
      </div>
      <SolverPanel toast={toast} />
      </div>

      {dialog && (
        <ProfileDialog
          mode={dialog.mode} profile={dialog.profile} groups={groups} saved={saved} toast={toast}
          onClose={() => setDialog(null)}
          onDone={() => { setDialog(null); refresh(); refreshActive(); }}
        />
      )}
      {importing && <ImportDialog toast={toast} onClose={() => setImporting(false)} onDone={() => { setImporting(false); refresh(); }} />}
      {assign && <AssignProxyDialog ids={assign} saved={saved} toast={toast} onClose={() => setAssign(null)} onDone={() => { setAssign(null); refresh(); }} />}
      {tagIds && <TagDialog ids={tagIds} toast={toast} onClose={() => setTagIds(null)} onDone={() => { setTagIds(null); refresh(); }} />}
      {cookiesFor && <CookiesDialog profile={cookiesFor} toast={toast} onClose={() => setCookiesFor(null)} />}
      {confirm && (
        <Confirm
          title={confirm.length === 1 ? 'Delete this profile?' : `Delete ${confirm.length} profiles?`}
          message="This stops the browser if it is open and permanently removes the profile and its browser data (cookies, history, logins). This cannot be undone."
          confirmLabel={confirm.length === 1 ? 'Delete profile' : `Delete ${confirm.length} profiles`}
          onConfirm={() => doDelete(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
