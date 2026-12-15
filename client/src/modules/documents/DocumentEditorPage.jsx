import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import api, { errorMessage } from '../../lib/api';
import { localDate } from '../../lib/format';
import { Card, PageLoader, Alert } from '../../components/ui';
import SearchSelect from '../../components/SearchSelect';
import Select from '../../components/Select';
import Icon from '../../components/Icon';
import {
  getTemplate, previewDocument, createDocument, updateDocument, getDocument,
  listProjectsForDocs, getProjectForDocs, listClientsForDocs, getClientForDocs, listVendorsForDocs, getVendorForDocs,
} from './api';
import { printHtml } from './print';
import ShareModal from './ShareModal';

// ---------------------------------------------------------------------------
// Field auto-fill: template fields can name a `source` (client.name, today…).
// ---------------------------------------------------------------------------
function resolveSource(source, ctx) {
  switch (source) {
    case 'today': return localDate();
    case 'company.name': return ctx.company?.name || '';
    case 'company.address': return ctx.company?.address || '';
    case 'project.name': return ctx.project?.name || '';
    case 'project.address': return ctx.project?.clientAddress || '';
    case 'client.name': return ctx.client?.name || ctx.project?.clientName || '';
    case 'client.phone': return ctx.client?.phone || ctx.project?.clientPhone || '';
    case 'client.address': return ctx.client?.address || ctx.project?.clientAddress || '';
    case 'vendor.name': return ctx.vendor?.name || '';
    case 'vendor.address': return [ctx.vendor?.address, ctx.vendor?.gstNumber && `GSTIN: ${ctx.vendor.gstNumber}`].filter(Boolean).join('\n');
    default: return '';
  }
}
const isPartySource = (s) => s && (s.startsWith('project') || s.startsWith('client') || s.startsWith('vendor'));

// ---------------------------------------------------------------------------
// Line items editor (columns come from the template: HSN, unit, L×B×D …)
// ---------------------------------------------------------------------------
const DEFAULT_COLUMNS = [
  { key: 'description', label: 'Description', type: 'text' },
  { key: 'qty', label: 'Qty', type: 'number' },
  { key: 'rate', label: 'Rate', type: 'money' },
  { key: 'amount', label: 'Amount', type: 'money', calc: 'qty*rate', sum: true },
];
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
function calcValue(calc, row) {
  if (calc.startsWith('product:')) {
    const vals = calc.slice(8).split(',').map((k) => num(row[k])).filter((v) => v != null);
    return vals.length ? vals.reduce((x, y) => x * y, 1) : null;
  }
  const [a, b] = calc.split('*');
  return num(row[a]) == null || num(row[b]) == null ? null : num(row[a]) * num(row[b]);
}
const fmt = (n, money) => (n == null ? '' : money ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(Math.round(n * 1000) / 1000));

function ItemsEditor({ value = [], onChange, columns }) {
  const cols = columns || DEFAULT_COLUMNS;
  const blankRow = () => Object.fromEntries(cols.filter((c) => !c.calc).map((c) => [c.key, '']));
  const rows = value.length ? value : [blankRow()];
  const update = (i, patch) => onChange(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const sums = {};
  for (const r of rows) for (const c of cols) if (c.sum) { const v = c.calc ? calcValue(c.calc, r) : num(r[c.key]); if (v != null) sums[c.key] = (sums[c.key] || 0) + v; }
  const width = (c) => (c.key === 'description' ? 'min-w-0 flex-[3]' : c.type === 'date' ? 'w-36 shrink-0' : c.type === 'text' ? 'min-w-0 flex-1' : c.type === 'money' ? 'w-28 shrink-0' : 'w-20 shrink-0');
  const right = (c) => ['number', 'money'].includes(c.type);
  return (
    <div className="overflow-x-auto">
      <div className={`space-y-1.5 ${cols.length > 5 ? 'min-w-[640px]' : 'min-w-[420px]'}`}>
        <div className="flex gap-2 px-0.5 text-xs font-semibold text-slate-500">
          <span className="w-6 shrink-0 text-center">#</span>
          {cols.map((c) => <span key={c.key} className={`${width(c)} truncate ${right(c) ? 'text-right' : ''}`} title={c.label}>{c.label}</span>)}
          <span className="w-8 shrink-0" />
        </div>
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-6 shrink-0 text-center text-xs text-slate-400">{i + 1}</span>
            {cols.map((c) => (c.calc ? (
              <span key={c.key} className={`${width(c)} rounded-lg bg-slate-50 px-2 py-2 text-right text-sm tabular-nums text-slate-700 dark:bg-slate-700/60 dark:text-slate-200`}>{fmt(calcValue(c.calc, r), c.type === 'money') || '—'}</span>
            ) : (
              <input
                key={c.key}
                className={`input ${width(c)} px-2 ${right(c) ? 'text-right' : ''}`}
                type={right(c) ? 'number' : c.type === 'date' ? 'date' : 'text'}
                step={c.type === 'money' ? '0.01' : 'any'}
                placeholder={c.label}
                aria-label={`${c.label} row ${i + 1}`}
                value={r[c.key] ?? ''}
                onChange={(e) => update(i, { [c.key]: e.target.value })}
              />
            )))}
            <button type="button" className="btn-ghost w-8 shrink-0 px-0 text-red-500" onClick={() => onChange(rows.filter((_, idx) => idx !== i))} aria-label={`Remove row ${i + 1}`}>×</button>
          </div>
        ))}
        {Object.keys(sums).length > 0 && (
          <div className="flex gap-2 border-t border-slate-200 pt-1.5 text-sm font-semibold dark:border-slate-700">
            <span className="w-6 shrink-0" />
            {cols.map((c, idx) => <span key={c.key} className={`${width(c)} ${right(c) ? 'text-right tabular-nums' : ''}`}>{c.sum ? fmt(sums[c.key] || 0, c.type === 'money') : idx === 0 ? 'Total' : ''}</span>)}
            <span className="w-8 shrink-0" />
          </div>
        )}
        <button type="button" className="btn-ghost btn-sm text-brand-600" onClick={() => onChange([...rows, blankRow()])}><Icon name="add" className="h-3.5 w-3.5" /> Add row</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live A4 preview — the rendered document, scaled to the column width.
// ---------------------------------------------------------------------------
const A4_W = 794;
function LivePreview({ html, busy }) {
  const boxRef = useRef(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / A4_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={boxRef} className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-900">
      <div style={{ height: 1123 * scale }}>
        <iframe
          title="Document preview"
          srcDoc={html || '<p style="font:14px system-ui;color:#94a3b8;padding:40px;text-align:center">Preview appears here</p>'}
          sandbox="allow-same-origin"
          style={{ width: A4_W, height: 1123, transform: `scale(${scale})`, transformOrigin: '0 0', border: 0, background: '#fff' }}
        />
      </div>
      {busy && <span className="absolute right-2 top-2 rounded-md bg-white/90 px-2 py-0.5 text-[11px] text-slate-500 shadow-sm">Updating…</span>}
    </div>
  );
}

// Recently linked projects / clients, for one-click linking.
const RECENT_KEY = 'docs.recentParties';
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } };
const pushRecent = (p) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([p, ...readRecent().filter((x) => x.key !== p.key)].slice(0, 4))); } catch { /* storage off */ } };

/**
 * One page to create or edit a document: who it is for (a single picker —
 * choosing a project also links its client), the template's fields, and a
 * live preview beside them. Routes:
 *   /documents/new?template=KEY[&projectId=|&clientId=|&vendorId=|&copy=ID]
 *   /documents/:id/edit
 */
export default function DocumentEditorPage() {
  const { id: docIdParam } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { bootstrap, can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const company = bootstrap?.company || {};

  const [docId, setDocId] = useState(docIdParam ? Number(docIdParam) : null);
  const templateParam = params.get('template');
  const copyFrom = params.get('copy');

  const [tpl, setTpl] = useState(null);
  const [values, setValues] = useState({});
  const [title, setTitle] = useState('');
  const [link, setLink] = useState({ projectId: '', clientId: '', vendorId: '' });
  const [projects, setProjects] = useState([]);
  const [clients, setClients] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [designs, setDesigns] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState({ html: '', busy: false });
  const [mobileView, setMobileView] = useState('edit');
  const [sharing, setSharing] = useState(null);
  const [recent, setRecent] = useState(readRecent);
  const [missing, setMissing] = useState([]); // keys of empty required fields after a save attempt

  // Directory data for the pickers.
  useEffect(() => {
    listProjectsForDocs().then(setProjects);
    listClientsForDocs().then(setClients);
    listVendorsForDocs().then(setVendors);
    api.get('/documents/designs').then((r) => setDesigns(r.data.data?.designs || [])).catch(() => {});
  }, []);

  // Fill empty party-sourced fields from the linked records.
  const fillSources = useCallback((t, ctx) => setValues((prev) => {
    const next = { ...prev };
    for (const f of t?.fields || []) {
      if (!isPartySource(f.source)) continue;
      if (next[f.key] == null || next[f.key] === '') {
        const v = resolveSource(f.source, { company, ...ctx });
        if (v) next[f.key] = v;
      }
    }
    return next;
  }), [company]);

  // Load the template (+ existing document when editing / copying).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let doc = null;
        if (docIdParam) doc = await getDocument(docIdParam);
        else if (copyFrom) doc = await getDocument(copyFrom);
        const key = doc?.templateKey || templateParam;
        if (!key) { navigate('/documents?tab=templates', { replace: true }); return; }
        const t = await getTemplate(key);
        if (cancelled) return;
        setTpl(t);
        const numbered = t.fields.some((f) => f.key === 'reference');
        const nextNo = async () => (numbered ? (await api.get('/documents/next-number', { params: { templateKey: t.key } }).then((r) => r.data.data.reference).catch(() => '')) : '');
        if (doc) {
          const data = { ...(doc.data || {}) };
          if (copyFrom && !docIdParam) {
            delete data.reference;
            const no = await nextNo();
            if (no) data.reference = no;
            if (t.fields.some((f) => f.key === 'date')) data.date = localDate();
          }
          setValues(data);
          setTitle(docIdParam ? doc.title || t.name : `${doc.title || t.name} (copy)`);
          setLink({ projectId: doc.projectId || '', clientId: doc.clientId || '', vendorId: doc.vendorId || '' });
          return;
        }
        // Fresh document: company / today / defaults first.
        const seed = {};
        for (const f of t.fields) {
          if (f.source && !isPartySource(f.source)) { const v = resolveSource(f.source, { company }); if (v) seed[f.key] = v; }
          if (seed[f.key] == null && f.default != null && f.default !== '') seed[f.key] = f.default;
        }
        const no = await nextNo();
        if (no && !seed.reference) seed.reference = no;
        setValues(seed);
        setTitle(t.name);
        const pid = params.get('projectId');
        const cid = params.get('clientId');
        const vid = params.get('vendorId');
        if (pid) await linkProject(pid, t);
        else if (cid) await linkClient(cid, t);
        if (vid) await linkVendor(vid, t);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docIdParam, templateParam, copyFrom]);

  // Only one running project? Link it straight away on a new document.
  useEffect(() => {
    if (!tpl || docIdParam || copyFrom || link.projectId || link.clientId || params.get('clientId') || params.get('vendorId')) return;
    const running = projects.filter((p) => !['completed', 'cancelled'].includes(p.status));
    if (running.length === 1) linkProject(running[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl, projects]);

  async function linkProject(pid, t = tpl) {
    if (!pid) { setLink((l) => ({ ...l, projectId: '', clientId: '' })); return; }
    const detail = await getProjectForDocs(pid);
    if (!detail) return;
    const client = clients.find((c) => c.name === detail.clientName) || (await listClientsForDocs()).find((c) => c.name === detail.clientName);
    setLink((l) => ({ ...l, projectId: Number(pid), clientId: client?.id || '' }));
    fillSources(t, { project: detail, client: client ? await getClientForDocs(client.id) : null });
    const entry = { key: `p:${pid}`, label: detail.name, sub: detail.clientName };
    pushRecent(entry);
    setRecent(readRecent());
    setDirty(true);
  }
  async function linkClient(cid, t = tpl) {
    if (!cid) { setLink((l) => ({ ...l, projectId: '', clientId: '' })); return; }
    const c = await getClientForDocs(cid);
    if (!c) return;
    setLink((l) => ({ ...l, projectId: '', clientId: Number(cid) }));
    fillSources(t, { client: c });
    pushRecent({ key: `c:${cid}`, label: c.name, sub: 'Client' });
    setRecent(readRecent());
    setDirty(true);
  }
  async function linkVendor(vid, t = tpl) {
    setLink((l) => ({ ...l, vendorId: vid ? Number(vid) : '' }));
    if (!vid) return;
    const v = await getVendorForDocs(vid);
    if (v) fillSources(t, { vendor: v });
    setDirty(true);
  }

  // One picker for "who is this for": projects first, then clients.
  const partyOptions = useMemo(() => [
    ...projects.map((p) => ({ id: `p:${p.id}`, label: p.name, sub: `Project · ${p.clientName || ''}${p.referenceNumber ? ` · ${p.referenceNumber}` : ''}` })),
    ...clients.map((c) => ({ id: `c:${c.id}`, label: c.name, sub: `Client${c.phone ? ` · ${c.phone}` : ''}` })),
  ], [projects, clients]);
  const partyValue = link.projectId ? `p:${link.projectId}` : link.clientId ? `c:${link.clientId}` : '';
  const pickParty = (v) => {
    if (!v) return linkProject('');
    const [kind, idv] = String(v).split(':');
    return kind === 'p' ? linkProject(idv) : linkClient(idv);
  };
  const linkedClientName = link.projectId && link.clientId ? clients.find((c) => c.id === link.clientId)?.name : null;
  const usesVendor = (tpl?.fields || []).some((f) => f.source?.startsWith('vendor'));

  const setVal = (key, v) => { setValues((prev) => ({ ...prev, [key]: v })); setDirty(true); setMissing((m) => m.filter((k) => k !== key)); };

  // Live preview, refreshed shortly after typing stops.
  useEffect(() => {
    if (!tpl) return undefined;
    setPreview((p) => ({ ...p, busy: true }));
    const t = setTimeout(() => {
      previewDocument(tpl.key, values)
        .then(({ html }) => setPreview({ html, busy: false }))
        .catch(() => setPreview((p) => ({ ...p, busy: false })));
    }, 500);
    return () => clearTimeout(t);
  }, [tpl, values]);

  // Warn before leaving with unsaved changes (browser tab close / reload).
  useEffect(() => {
    if (!dirty) return undefined;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const missingRequired = () => (tpl?.fields || [])
    .filter((f) => f.required && f.type !== 'items')
    .filter((f) => !values[f.key] || String(values[f.key]).trim() === '');

  const save = async (after) => {
    const empty = missingRequired();
    if (empty.length) {
      setMissing(empty.map((f) => f.key));
      setMobileView('edit');
      document.getElementById(`df-${empty[0].key}`)?.focus();
      toast.error(`Please fill: ${empty.map((f) => f.label).join(', ')}`);
      return null;
    }
    setSaving(true);
    try {
      const body = {
        title: title.trim() || tpl.name,
        data: values,
        projectId: link.projectId ? Number(link.projectId) : null,
        clientId: link.clientId ? Number(link.clientId) : null,
        vendorId: link.vendorId ? Number(link.vendorId) : null,
      };
      let saved;
      if (docId) saved = await updateDocument(docId, body);
      else {
        const create = { templateKey: tpl.key, ...body };
        for (const k of ['projectId', 'clientId', 'vendorId']) if (create[k] == null) delete create[k];
        if (values.reference) create.reference = values.reference;
        saved = await createDocument(create);
        setDocId(saved.id);
        navigate(`/documents/${saved.id}/edit`, { replace: true });
      }
      setDirty(false);
      toast.success(docId ? 'Document saved' : 'Document created');
      if (after === 'print') printHtml(preview.html || (await previewDocument(tpl.key, values)).html);
      if (after === 'share') setSharing({ ...saved, title: body.title });
      return saved;
    } catch (err) {
      toast.error(errorMessage(err));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const leave = async () => {
    if (dirty && !(await confirm({ title: 'Leave without saving?', message: 'Your changes to this document will be lost.', confirmLabel: 'Leave' }))) return;
    navigate('/documents');
  };

  if (error) return <Alert>{error}</Alert>;
  if (!tpl) return <PageLoader className="min-h-[50vh]" />;

  const fields = tpl.fields.filter((f) => !f.legacy || (values[f.key] != null && values[f.key] !== '' && !(Array.isArray(values[f.key]) && !values[f.key].length)));
  const renderField = (f) => {
    const v = values[f.key] ?? '';
    const idf = `df-${f.key}`;
    if (f.type === 'items') return <ItemsEditor value={Array.isArray(v) ? v : []} onChange={(rows) => setVal(f.key, rows)} columns={f.columns} />;
    if (f.type === 'textarea') return <textarea id={idf} className="input" rows={3} value={v} onChange={(e) => setVal(f.key, e.target.value)} placeholder={f.placeholder || ''} />;
    if (f.type === 'select') {
      return (
        <Select id={idf} className="input" value={v} onChange={(e) => setVal(f.key, e.target.value)}>
          <option value="">—</option>
          {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
      );
    }
    const type = f.type === 'date' ? 'date' : f.type === 'number' || f.type === 'money' ? 'number' : 'text';
    return <input id={idf} className="input" type={type} step={f.type === 'money' ? '0.01' : undefined} value={v} onChange={(e) => setVal(f.key, e.target.value)} placeholder={f.placeholder || ''} />;
  };

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <button type="button" className="btn-secondary mt-0.5 h-9 w-9 shrink-0 p-0" onClick={leave} title="Back to documents" aria-label="Back"><Icon name="arrowLeft" className="h-4 w-4" /></button>
          <div className="min-w-0 flex-1">
            <input
              className="w-full max-w-xl rounded-lg border border-transparent bg-transparent px-1 text-[22px] font-bold tracking-tight text-slate-900 hover:border-slate-200 focus:border-brand-500 focus:bg-white focus:outline-none dark:text-white dark:focus:bg-slate-800"
              value={title}
              onChange={(e) => { setTitle(e.target.value); setDirty(true); }}
              aria-label="Document title"
            />
            <p className="px-1 text-[13px] text-slate-500">{tpl.name}{docId ? '' : ' · new'}{dirty ? ' · unsaved changes' : docId ? ' · saved' : ''}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <button className="btn-secondary" onClick={() => save('share')} disabled={saving}><Icon name="whatsapp" className="h-4 w-4" /> Share</button>
          <button className="btn-secondary" onClick={() => save('print')} disabled={saving}><Icon name="print" className="h-4 w-4" /> Print / PDF</button>
          <button className="btn-primary" onClick={() => save()} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>

      <div className="segmented mb-3 flex w-full xl:hidden">
        <button type="button" className={`seg ${mobileView === 'edit' ? 'seg-on' : ''}`} onClick={() => setMobileView('edit')}>Fill in</button>
        <button type="button" className={`seg ${mobileView === 'preview' ? 'seg-on' : ''}`} onClick={() => setMobileView('preview')}>Preview</button>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
        <div className={`space-y-4 ${mobileView === 'edit' ? '' : 'hidden xl:block'}`}>
          <Card>
            <h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">For</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label" htmlFor="doc-party">Project or client</label>
                <SearchSelect
                  options={partyOptions}
                  value={partyValue}
                  onChange={pickParty}
                  getLabel={(o) => o.label}
                  getSub={(o) => o.sub}
                  placeholder="Search a project or client…"
                />
                {linkedClientName && <p className="mt-1 text-xs text-slate-500">Client: <b className="font-medium text-slate-700 dark:text-slate-200">{linkedClientName}</b> — filled in from the project.</p>}
                {!partyValue && recent.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-slate-400">Recent:</span>
                    {recent.map((r) => <button key={r.key} type="button" className="chip" onClick={() => pickParty(r.key)}>{r.label}</button>)}
                  </div>
                )}
              </div>
              {(usesVendor || link.vendorId) && (
                <div>
                  <label className="label">Vendor / contractor</label>
                  <SearchSelect options={vendors} value={link.vendorId} onChange={(v) => linkVendor(v)} getLabel={(v) => v.name} getSub={(v) => v.category || v.phone} placeholder="Search vendors…" />
                </div>
              )}
              <div>
                <label className="label" htmlFor="doc-layout">Layout</label>
                <Select id="doc-layout" className="input" value={values._design || ''} onChange={(e) => { const v = e.target.value; setValues((prev) => { const next = { ...prev }; if (v) next._design = v; else delete next._design; return next; }); setDirty(true); }}>
                  <option value="">Company default</option>
                  {designs.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
                </Select>
              </div>
            </div>
          </Card>

          <Card>
            <h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Details</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {fields.map((f) => (
                <div key={f.key} className={`${f.type === 'items' || f.type === 'textarea' ? 'sm:col-span-2' : ''} ${missing.includes(f.key) ? '[&_.input]:border-red-400 [&_.input]:ring-2 [&_.input]:ring-red-100' : ''}`}>
                  <label className="label" htmlFor={`df-${f.key}`}>{f.label}{f.required && <span className="text-red-500"> *</span>}</label>
                  {renderField(f)}
                  {missing.includes(f.key) && <p className="mt-1 text-xs text-red-600">Required</p>}
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className={`${mobileView === 'preview' ? '' : 'hidden xl:block'}`}>
          <div className="xl:sticky xl:top-0">
            <LivePreview html={preview.html} busy={preview.busy} />
          </div>
        </div>
      </div>

      {sharing && <ShareModal doc={sharing} onClose={() => setSharing(null)} />}
      {!can('documents.create') && !docId && <p className="mt-3 text-xs text-slate-400">You can view this template, but your role cannot save documents.</p>}
    </div>
  );
}
