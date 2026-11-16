import React, { useEffect, useState } from 'react';
import { invoke } from '../api.js';
import { Icon } from '../ui.jsx';

export default function Extensions({ toast }) {
  const [list, setList] = useState(null);
  const [path, setPath] = useState('');

  useEffect(() => { invoke('settings:get').then((d) => setList(d.extensions)).catch((e) => toast(e.message, 'error')); }, [toast]);

  async function save(next) {
    try { setList((await invoke('settings:set', { extensions: next })).extensions); return true; }
    catch (e) { toast(e.message, 'error'); return false; }
  }
  async function add(e) {
    e.preventDefault();
    if (list.includes(path.trim())) return toast('That folder is already added', 'error');
    if (await save([...list, path.trim()])) { setPath(''); toast('Extension added. It loads the next time a profile opens.', 'success'); }
  }

  if (!list) return <div className="page"><p className="muted">Loading…</p></div>;
  return (
    <div className="page">
      <header className="page-head"><div><h1>Extensions</h1><p className="muted">Unpacked Chrome extension folders loaded into every profile you open.</p></div></header>
      <form className="toolbar" onSubmit={add}>
        <input type="text" value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\Extensions\my-extension" aria-label="Extension folder" style={{ width: 380 }} spellCheck={false} />
        <button type="submit" className="btn primary" disabled={!path.trim()}><Icon name="plus" /> Add folder</button>
      </form>
      <div className="table" role="table" aria-label="Extensions">
        <div className="tr th ext" role="row"><span>Folder</span><span /></div>
        {list.length === 0 && <div className="empty"><strong>No extensions</strong><span>Add the folder of an unpacked extension (the one that contains manifest.json).</span></div>}
        {list.map((x) => (
          <div className="tr ext" role="row" key={x}>
            <span className="mono-sm">{x}</span>
            <span className="actions"><button type="button" className="icon-btn danger" aria-label={`Remove ${x}`} onClick={() => save(list.filter((y) => y !== x))}><Icon name="trash" /></button></span>
          </div>
        ))}
      </div>
      <p className="hint" style={{ marginTop: 12 }}>Applies to profiles opened after you add it. Depends on the browser engine accepting extension launch options.</p>
    </div>
  );
}
