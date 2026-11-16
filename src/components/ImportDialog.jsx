import React, { useRef, useState } from 'react';
import { invoke } from '../api.js';
import { Dialog, Icon } from '../ui.jsx';

const BATCH = 10;

export default function ImportDialog({ onClose, onDone, toast }) {
  const file = useRef(null);
  const [parsed, setParsed] = useState(null); // { rows, ok, bad }
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [run, setRun] = useState(null); // { done, total, failed:[{line,error}] }
  const [finished, setFinished] = useState(false);

  async function pick(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setError(''); setParsed(null); setRun(null); setFinished(false);
    if (f.size > 2 * 1024 * 1024) return setError('The file is larger than 2 MB');
    try {
      const text = await f.text();
      setFileName(f.name);
      setParsed(await invoke('profiles:importParse', { text }));
    } catch (err) { setError(err.message); }
  }

  async function start() {
    const rows = parsed.rows.filter((r) => !r.error);
    const failed = [];
    setRun({ done: 0, total: rows.length, failed });
    for (let i = 0; i < rows.length; i += BATCH) {
      try {
        const res = await invoke('profiles:importRun', { rows: rows.slice(i, i + BATCH) });
        res.filter((r) => !r.ok).forEach((r) => failed.push({ line: r.line, error: r.error }));
      } catch (err) {
        // The whole batch failed (for example the engine stopped). Stop here and say so.
        setRun({ done: i, total: rows.length, failed: [...failed, { line: 0, error: err.message }] });
        setFinished(true);
        return;
      }
      setRun({ done: Math.min(i + BATCH, rows.length), total: rows.length, failed: [...failed] });
    }
    setFinished(true);
    const okN = rows.length - failed.length;
    toast(`${okN} profile${okN === 1 ? '' : 's'} imported${failed.length ? `, ${failed.length} failed` : ''}`, failed.length ? 'error' : 'success');
  }

  const running = run && !finished;
  return (
    <Dialog title="Import profiles from CSV" width={680} onClose={running ? () => {} : (finished ? onDone : onClose)}
      footer={finished
        ? <button type="button" className="btn primary" onClick={onDone}>Done</button>
        : <>
            <button type="button" className="btn" onClick={onClose} disabled={running}>Cancel</button>
            <button type="button" className="btn primary" disabled={!parsed || parsed.ok === 0 || running} onClick={start}>
              {running ? `Importing ${run.done} / ${run.total}…` : `Import ${parsed ? parsed.ok : 0} profile${parsed && parsed.ok === 1 ? '' : 's'}`}
            </button>
          </>}>
      <div className="stack lg">
        <p className="muted small" style={{ margin: 0 }}>Columns: <code>name</code> (required), <code>group</code>, <code>proxy</code>, <code>proxy_type</code>, <code>platform</code>, <code>tags</code>, <code>notes</code>. Missing groups are created.</p>
        <div className="row">
          <input ref={file} type="file" accept=".csv,text/csv" onChange={pick} hidden aria-label="CSV file" />
          <button type="button" className="btn" onClick={() => file.current.click()} disabled={running}><Icon name="upload" /> Choose CSV file</button>
          <button type="button" className="btn" onClick={() => invoke('profiles:template').then((p) => p && toast('Template saved to ' + p, 'success')).catch((e) => toast(e.message, 'error'))}><Icon name="download" /> Download template</button>
          {fileName && <span className="muted small">{fileName}</span>}
        </div>
        {error && <div className="banner err" role="alert"><Icon name="alert" /><span>{error}</span></div>}

        {parsed && !run && (
          <>
            <div className="small"><strong>{parsed.ok}</strong> ready to import{parsed.bad > 0 && <>, <strong className="err-text">{parsed.bad}</strong> will be skipped</>}.</div>
            <div className="table-scroll">
              <table className="mini">
                <thead><tr><th>Row</th><th>Name</th><th>Group</th><th>Proxy</th><th>Tags</th><th /></tr></thead>
                <tbody>
                  {parsed.rows.slice(0, 200).map((r) => (
                    <tr key={r.line} className={r.error ? 'bad' : ''}>
                      <td>{r.line}</td><td>{r.name || '—'}</td><td>{r.group || '—'}</td><td>{r.proxyLabel || '—'}</td><td>{r.tags.join(', ') || '—'}</td>
                      <td className="err-text">{r.error || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsed.rows.length > 200 && <div className="muted small" style={{ padding: 8 }}>Showing 200 of {parsed.rows.length}. All valid rows are imported.</div>}
            </div>
            <p className="hint" style={{ margin: 0 }}>Proxy passwords are used to create the profile and are not shown here.</p>
          </>
        )}

        {run && (
          <div className="stack">
            <div className="bar big"><i style={{ width: `${(run.done / run.total) * 100}%` }} /></div>
            <div className="small">{run.done} of {run.total} processed{run.failed.length > 0 && <> · <span className="err-text">{run.failed.length} failed</span></>}</div>
            {run.failed.length > 0 && (
              <ul className="fail-list">
                {run.failed.slice(0, 20).map((f, i) => <li key={i}>{f.line ? `Row ${f.line}: ` : ''}{f.error}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
