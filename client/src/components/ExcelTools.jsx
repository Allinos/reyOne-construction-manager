import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import Icon from './Icon';
import { Spinner } from './ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage } from '../lib/api';
import { exportXlsx, templateXlsx, readSheet, cleanRow } from '../lib/excel';
import { DATASETS } from '../lib/datasets';

const today = () => new Date().toISOString().slice(0, 10);

// "Excel" menu for a list page: export everything, and (where allowed) import
// from a sheet with a downloadable template.
export default function ExcelMenu({ dataset, params, onImported, label = 'Excel' }) {
  const ds = DATASETS[dataset];
  const { can } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const ref = useRef(null);
  const canImport = ds.create && (!ds.perm || can(ds.perm));

  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);

  const doExport = async () => {
    setOpen(false);
    setBusy(true);
    try {
      const rows = await ds.load(params);
      await exportXlsx(`${ds.file}-${today()}`, ds.columns, rows, { title: ds.title, note: `Exported ${new Date().toLocaleString()} · ${rows.length} rows`, sheet: ds.title });
      toast.success(`Exported ${rows.length} rows`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" className="btn-secondary" onClick={() => setOpen((o) => !o)} disabled={busy} aria-haspopup="menu" aria-expanded={open}>
        {busy ? <Spinner className="h-4 w-4" /> : <Icon name="table" className="h-4 w-4" />} {label}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-1 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-pop dark:border-slate-700 dark:bg-slate-800">
          <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-700" onClick={doExport}><Icon name="download" className="h-4 w-4 text-slate-400" /> Export to Excel</button>
          {canImport && <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-700" onClick={() => { setOpen(false); setImporting(true); }}><Icon name="upload" className="h-4 w-4 text-slate-400" /> Import from Excel…</button>}
        </div>
      )}
      {importing && <ImportModal ds={ds} onClose={() => setImporting(false)} onDone={() => { setImporting(false); onImported?.(); }} />}
    </div>
  );
}

function ImportModal({ ds, onClose, onDone }) {
  const toast = useToast();
  const columns = ds.columns.filter((c) => !c.exportOnly);
  const [sheet, setSheet] = useState(null); // { rows: [{ value, errors, raw }], unknown, missing, fileName }
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null); // { done, total, failed: [] }
  const fileRef = useRef(null);

  const pick = async (file) => {
    if (!file) return;
    setError(''); setSheet(null);
    try {
      const r = await readSheet(file, columns);
      setSheet({ ...r, fileName: file.name, rows: r.rows.map((raw) => ({ raw, ...cleanRow(raw, columns) })) });
    } catch (e) { setError(e.message || 'Could not read the file'); }
  };

  const valid = sheet ? sheet.rows.filter((r) => !r.errors.length) : [];

  const run = async () => {
    const failed = [];
    setProgress({ done: 0, total: valid.length, failed });
    for (let i = 0; i < valid.length; i += 1) {
      try { await ds.create(valid[i].value); } catch (e) { failed.push({ row: valid[i].raw, error: errorMessage(e) }); }
      setProgress({ done: i + 1, total: valid.length, failed: [...failed] });
    }
    const ok = valid.length - failed.length;
    if (ok) toast.success(`Imported ${ok} ${ds.title.toLowerCase()}`);
    if (!failed.length) onDone();
  };

  const downloadFailed = () => exportXlsx(`${ds.file}-not-imported`, [...columns, { key: '_error', label: 'Problem', width: 50 }],
    [...(sheet?.rows.filter((r) => r.errors.length).map((r) => ({ ...r.raw, _error: r.errors.join('; ') })) || []), ...(progress?.failed || []).map((f) => ({ ...f.row, _error: f.error }))]);

  const finished = progress && progress.done === progress.total;
  return (
    <Modal open onClose={progress && !finished ? () => {} : (finished ? onDone : onClose)} title={`Import ${ds.title.toLowerCase()} from Excel`} wide
      footer={
        finished ? (
          <>
            {(progress.failed.length > 0 || sheet.rows.some((r) => r.errors.length)) && <button className="btn-secondary mr-auto" onClick={downloadFailed}>Download rows not imported</button>}
            <button className="btn-primary" onClick={onDone}>Done</button>
          </>
        ) : (
          <>
            <button className="btn-secondary" onClick={onClose} disabled={!!progress}>Cancel</button>
            <button className="btn-primary" disabled={!valid.length || !!progress || sheet?.missing?.length} onClick={run}>
              {progress ? <><Spinner className="h-4 w-4" /> {progress.done}/{progress.total}</> : `Import ${valid.length} row${valid.length === 1 ? '' : 's'}`}
            </button>
          </>
        )
      }>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-600">
          <div className="mr-auto min-w-0">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{sheet ? sheet.fileName : 'Choose an Excel (.xlsx) or CSV file'}</p>
            <p className="text-xs text-slate-500">First row = column headings. Columns: {columns.map((c) => c.label + (c.required ? '*' : '')).join(', ')}</p>
          </div>
          <button type="button" className="btn-ghost btn-sm" onClick={() => templateXlsx(`${ds.file}-import-template`, columns)}><Icon name="download" className="h-4 w-4" /> Template</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => fileRef.current?.click()} disabled={!!progress}><Icon name="upload" className="h-4 w-4" /> {sheet ? 'Choose another' : 'Choose file'}</button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {sheet?.missing?.length > 0 && <p className="text-sm text-red-600">Missing required column{sheet.missing.length > 1 ? 's' : ''}: {sheet.missing.join(', ')}</p>}
        {sheet?.unknown?.length > 0 && <p className="text-xs text-slate-500">Ignored columns: {sheet.unknown.join(', ')}</p>}
        {sheet && (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              <b>{valid.length}</b> ready to import{sheet.rows.length - valid.length > 0 && <> · <span className="font-semibold text-red-600">{sheet.rows.length - valid.length} with problems</span> (skipped)</>}
            </p>
            <div className="max-h-[45vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="table-base text-xs">
                <thead className="table-head"><tr><th>#</th>{columns.map((c) => <th key={c.key}>{c.label}</th>)}<th>Check</th></tr></thead>
                <tbody>
                  {sheet.rows.slice(0, 300).map((r, i) => (
                    <tr key={i} className={r.errors.length ? 'bg-red-50/60 dark:bg-red-900/10' : ''}>
                      <td className="text-slate-400">{i + 1}</td>
                      {columns.map((c) => <td key={c.key} className="max-w-[12rem] truncate">{String(r.raw[c.key] ?? '')}</td>)}
                      <td className={r.errors.length ? 'text-red-600' : 'text-emerald-600'}>{r.errors.length ? r.errors.join('; ') : 'OK'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sheet.rows.length > 300 && <p className="text-xs text-slate-400">Showing the first 300 of {sheet.rows.length} rows.</p>}
          </>
        )}
        {finished && progress.failed.length > 0 && (
          <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20">
            {progress.failed.length} row{progress.failed.length > 1 ? 's were' : ' was'} rejected, e.g. “{progress.failed[0].error}”. Download them, fix and import again.
          </div>
        )}
      </div>
    </Modal>
  );
}
