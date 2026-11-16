import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from './api.js';
import { Icon, Toasts } from './ui.jsx';
import Profiles from './pages/Profiles.jsx';
import Groups from './pages/Groups.jsx';
import Proxies from './pages/Proxies.jsx';
import Settings from './pages/Settings.jsx';
import Solver from './pages/Solver.jsx';
import Extensions from './pages/Extensions.jsx';
import Activity from './pages/Activity.jsx';

const NAV = [
  ['profiles', 'Profiles', 'user'],
  ['groups', 'Groups', 'folder'],
  ['solver', 'Solver', 'shield'],
  ['proxies', 'Proxies', 'globe'],
  ['extensions', 'Extensions', 'grid'],
  ['activity', 'Activity', 'list'],
  ['settings', 'Settings', 'settings'],
];

export default function App() {
  const [page, setPage] = useState('profiles');
  const [status, setStatus] = useState({ online: null });
  const [data, setData] = useState({ profiles: [], groups: [] });
  const [loaded, setLoaded] = useState(false);
  const [listError, setListError] = useState('');
  const [active, setActive] = useState({});
  const [saved, setSaved] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [groupFilter, setGroupFilter] = useState('');

  const toast = useCallback((msg, kind = 'info') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setData(await invoke('profiles:list'));
      setListError('');
    } catch (e) {
      setListError(e.message);
    }
    setLoaded(true);
  }, []);

  const refreshSaved = useCallback(async () => {
    try { setSaved(await invoke('proxies:list')); } catch { /* keep old list */ }
  }, []);

  const refreshStatus = useCallback(async () => {
    try { setStatus(await invoke('am:status')); } catch (e) { setStatus({ online: false, error: e.message }); }
  }, []);

  // Which profiles are running? The Local API has no "list running" call, so ask per profile.
  const idsRef = useRef([]);
  idsRef.current = data.profiles.map((p) => p.id);
  const polling = useRef(false);
  const refreshActive = useCallback(async () => {
    if (polling.current || !idsRef.current.length) return;
    polling.current = true;
    try { setActive(await invoke('browser:active', { ids: idsRef.current })); } catch { /* offline */ }
    polling.current = false;
  }, []);

  useEffect(() => { refresh(); refreshStatus(); refreshSaved(); }, [refresh, refreshStatus, refreshSaved]);

  useEffect(() => {
    const a = setInterval(() => !document.hidden && refreshStatus(), 5000);
    const b = setInterval(() => !document.hidden && refresh(), 20000);
    const c = setInterval(() => !document.hidden && refreshActive(), 2500);
    return () => { clearInterval(a); clearInterval(b); clearInterval(c); };
  }, [refresh, refreshStatus, refreshActive]);

  useEffect(() => { refreshActive(); }, [data.profiles.length, refreshActive]);

  // Coming back online after being offline: reload everything.
  const wasOnline = useRef(null);
  useEffect(() => {
    if (status.online && wasOnline.current === false) refresh();
    if (status.online !== null) wasOnline.current = status.online;
  }, [status.online, refresh]);

  const common = { data, active, status, toast, refresh, refreshActive, saved, refreshSaved, loaded, listError };

  return (
    <div className="app">
      <div className="titlebar">
        <span className="logo sm"><Icon name="shield" size={14} /></span>
        <span>Recaptcha Solver · Antidetect Browser</span>
      </div>
      <div className="shell">
      <aside className="side">
        <nav aria-label="Main">
          {NAV.map(([key, label, icon]) => (
            <button key={key} type="button" className={'nav' + (page === key ? ' on' : '')} aria-current={page === key ? 'page' : undefined} onClick={() => setPage(key)}>
              <Icon name={icon} size={19} /> {label}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className={'conn ' + (status.online === null ? '' : status.online ? 'up' : 'down')} role="status">
            <span className="dot" />
            <span>{status.online === null ? 'Starting…' : status.online ? 'Browser engine ready' : 'Browser engine not running'}</span>
          </div>
          <div className="credits">
            <span className="muted small">Solver credits</span>
            <strong>—</strong>
            <div className="bar"><i style={{ width: 0 }} /></div>
            <button type="button" className="btn" onClick={() => setPage('solver')}>Connect solver</button>
          </div>
        </div>
      </aside>
      <main className="main">
        {status.online === false && (
          <div className="banner warn" role="alert">
            <Icon name="alert" />
            <span>The browser engine is not running, so profiles cannot be listed or opened. This page reconnects by itself once it starts.</span>
            <button type="button" className="btn sm" onClick={() => { refreshStatus(); refresh(); }}>Retry now</button>
          </div>
        )}
        {page === 'profiles' && <Profiles {...common} groupFilter={groupFilter} setGroupFilter={setGroupFilter} />}
        {page === 'groups' && <Groups {...common} onOpenGroup={(g) => { setGroupFilter(g); setPage('profiles'); }} />}
        {page === 'solver' && <Solver {...common} />}
        {page === 'proxies' && <Proxies {...common} />}
        {page === 'extensions' && <Extensions {...common} />}
        {page === 'activity' && <Activity {...common} />}
        {page === 'settings' && <Settings {...common} refreshStatus={refreshStatus} />}
      </main>
      </div>
      <Toasts items={toasts} />
    </div>
  );
}
