import React, { useState } from 'react';
import { invoke } from '../api.js';
import { Dialog, Icon, proxyText } from '../ui.jsx';
import ProxyInput, { emptyProxy, toProxyPayload } from './ProxyInput.jsx';

const SCREENS = [
  ['auto', 'Automatic (realistic random)'],
  ['1920_1080', '1920 × 1080'],
  ['1366_768', '1366 × 768'],
  ['1536_864', '1536 × 864'],
  ['1440_900', '1440 × 900'],
  ['1600_900', '1600 × 900'],
  ['2560_1440', '2560 × 1440'],
];
const RUNTIMES = [
  ['default', 'Chromium (default)'],
  ['cloakbrowser', 'CloakBrowser (Chrome 146)'],
  ['firefox', 'Firefox'],
];

function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** mode: 'create' | 'edit'.  profile (edit only): row from profiles:list */
export default function ProfileDialog({ mode, profile, groups, saved, onClose, onDone, toast }) {
  const edit = mode === 'edit';
  const meta = (profile && profile.meta) || null;

  const [name, setName] = useState(edit ? profile.name : '');
  const [group, setGroup] = useState('');
  const [newGroup, setNewGroup] = useState('');
  const [domain, setDomain] = useState('');
  const [runtime, setRuntime] = useState('default');
  const [screen, setScreen] = useState('auto');
  const [proxy, setProxy] = useState(emptyProxy);
  const [proxyAction, setProxyAction] = useState('keep');
  const [acc, setAcc] = useState({ username: '', password: '', email: '', emailPassword: '', twofa: '' });
  const [notes, setNotes] = useState(meta ? meta.notes || '' : '');
  const [tags, setTags] = useState(meta && meta.tags ? meta.tags.join(', ') : '');
  const [openAfter, setOpenAfter] = useState(false);
  const [showAcc, setShowAcc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setA = (k) => (e) => setAcc({ ...acc, [k]: e.target.value });
  const groupValue = group === '__new' ? newGroup.trim() : group;

  const changed = !edit || name.trim() !== profile.name || Object.values(acc).some(Boolean) || proxyAction !== 'keep' || notes !== (meta ? meta.notes || '' : '') || tags !== (meta && meta.tags ? meta.tags.join(', ') : '');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!edit) {
        const r = await invoke('profiles:create', {
          name, group: groupValue, domain, runtime, screen, proxy: toProxyPayload(proxy), ...acc, notes, tags, openAfter,
        });
        if (r.openError) toast(`Profile created, but it did not open: ${r.openError}`, 'error');
        else toast(openAfter ? 'Profile created and opening' : 'Profile created', 'success');
      } else {
        const patch = { ...acc };
        if (name.trim() !== profile.name) patch.name = name;
        if (notes !== (meta ? meta.notes || '' : '')) patch.notes = notes;
        if (tags !== (meta && meta.tags ? meta.tags.join(', ') : '')) patch.tags = tags;
        patch.proxyAction = proxyAction;
        if (proxyAction === 'replace') patch.proxy = toProxyPayload(proxy);
        await invoke('profiles:update', { id: profile.id, patch });
        toast('Profile updated. A running browser uses the new proxy next time it starts.', 'success');
      }
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={edit ? `Edit ${profile.name}` : 'New profile'}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          {!edit && (
            <label className="check" style={{ marginRight: 'auto' }}>
              <input type="checkbox" checked={openAfter} onChange={(e) => setOpenAfter(e.target.checked)} /> Open after creating
            </label>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="profile-form" className="btn primary" disabled={busy || !changed}>
            {busy ? 'Saving…' : edit ? 'Save changes' : 'Create profile'}
          </button>
        </>
      }
    >
      <form id="profile-form" className="stack lg" onSubmit={submit}>
        {error && <div className="banner err" role="alert"><Icon name="alert" /><span>{error}</span></div>}

        <Field label="Profile name" hint={edit ? undefined : 'Leave blank to use the generated id'}>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Shop-07" maxLength={120} />
        </Field>

        {!edit && (
          <div className="grid2">
            <Field label="Group">
              <select value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">No group</option>
                {groups.map((g) => <option key={g} value={g}>{g}</option>)}
                <option value="__new">New group…</option>
              </select>
              {group === '__new' && <input type="text" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="Group name" style={{ marginTop: 6 }} />}
            </Field>
            <Field label="Platform (optional)" hint="Site this account belongs to">
              <input type="text" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="x.com" />
            </Field>
          </div>
        )}

        <div className="section">
          <h3>Proxy</h3>
          {edit && (
            <div className="muted small" style={{ marginBottom: 8 }}>
              Current: {meta && meta.proxy ? proxyText(meta.proxy) : meta ? 'No proxy' : 'unknown (this profile was created outside this app)'}
            </div>
          )}
          {edit && (
            <select value={proxyAction} onChange={(e) => setProxyAction(e.target.value)} aria-label="Proxy change" style={{ marginBottom: 8 }}>
              <option value="keep">Keep current proxy</option>
              <option value="replace">Replace with another proxy</option>
              <option value="remove">Remove proxy</option>
            </select>
          )}
          {(!edit || proxyAction === 'replace') && <ProxyInput value={proxy} onChange={setProxy} saved={saved} allowNone={!edit} />}
          {!edit && <div className="hint" style={{ marginTop: 6 }}>The browser matches the timezone to the proxy location when it can.</div>}
        </div>

        {!edit && (
          <div className="section">
            <h3>Browser</h3>
            <div className="grid2">
              <Field label="Engine">
                <select value={runtime} onChange={(e) => setRuntime(e.target.value)}>
                  {RUNTIMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="Screen size">
                <select value={screen} onChange={(e) => setScreen(e.target.value)}>
                  {SCREENS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
            </div>
          </div>
        )}

        <div className="section">
          <button type="button" className="link-btn" aria-expanded={showAcc} onClick={() => setShowAcc(!showAcc)}>
            {showAcc ? '▾' : '▸'} Account details (optional){edit ? ' — leave blank to keep as is' : ''}
          </button>
          {showAcc && (
            <div className="stack" style={{ marginTop: 10 }}>
              <div className="grid2">
                <Field label="Username"><input type="text" value={acc.username} onChange={setA('username')} autoComplete="off" /></Field>
                <Field label="Password"><input type="password" value={acc.password} onChange={setA('password')} autoComplete="new-password" /></Field>
                <Field label="Email"><input type="text" value={acc.email} onChange={setA('email')} autoComplete="off" /></Field>
                <Field label="Email password"><input type="password" value={acc.emailPassword} onChange={setA('emailPassword')} autoComplete="new-password" /></Field>
              </div>
              <Field label="2FA secret (TOTP)"><input type="password" value={acc.twofa} onChange={setA('twofa')} autoComplete="off" /></Field>
            </div>
          )}
        </div>

 <Field label="Tags" hint="Separate with commas, up to 6. Used to filter the profile list">
          <input type="text" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="vip, kenya" maxLength={160} />
        </Field>

        <Field label="Notes" hint="Kept only in this app, not sent anywhere">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} />
        </Field>

        {edit && <div className="hint">Group, engine and screen size are fixed when a profile is created; they cannot be changed later.</div>}
      </form>
    </Dialog>
  );
}
