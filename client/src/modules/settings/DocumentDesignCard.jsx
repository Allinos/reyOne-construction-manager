import { useEffect, useMemo, useRef, useState } from 'react';
import api, { unwrap, errorMessage } from '../../lib/api';
import { updateSetting } from './api';
import { useToast } from '../../context/ToastContext';
import { Card, Spinner } from '../../components/ui';
import { sampleData } from '../documents/PreviewModal';

const PREVIEWS = [
  { key: 'invoice', label: 'Tax invoice' },
  { key: 'quotation', label: 'Quotation' },
  { key: 'work_order', label: 'Work order' },
  { key: 'cover_letter', label: 'Letter' },
];

// Save branding without losing keys another card changed meanwhile.
export async function saveBranding(patch) {
  const current = (await unwrap(api.get('/settings/documents')))?.branding || {};
  await updateSetting('documents', 'branding', { ...current, ...patch });
}

// Tiny drawing of each layout so the choice is visual, not a name.
function LayoutSketch({ design, p, d }) {
  const bar = (w, c = '#D9D3C7', h = 3) => <span className="block rounded-full" style={{ width: w, height: h, background: c }} />;
  const rows = (
    <span className="mt-1.5 block space-y-1">
      <span className="block h-[5px] rounded-sm" style={{ background: design === 'modern' ? p : design === 'bold' || design === 'corporate' ? d : design === 'minimal' ? '#111' : `${p}33` }} />
      {bar('100%')}{bar('100%')}{bar('60%')}
    </span>
  );
  const inner = {
    classic: <><span className="flex justify-between border-b-2 pb-1" style={{ borderColor: p }}>{bar(22, d, 4)}{bar(18, p, 4)}</span>{rows}</>,
    modern: <><span className="-m-2 mb-1 flex justify-between rounded-b-md p-2" style={{ background: p }}>{bar(22, '#fff', 4)}{bar(16, '#fff', 4)}</span>{rows}</>,
    bold: <span className="-ml-2 block border-l-4 pl-1.5" style={{ borderColor: p }}><span className="block h-[7px] w-[34px] rounded-sm" style={{ background: d }} /><span className="mt-1 block">{bar(20)}</span>{rows}</span>,
    minimal: <><span className="flex justify-between pb-1">{bar(24, '#333', 3)}{bar(16, '#999', 3)}</span>{rows}</>,
    elegant: <><span className="flex flex-col items-center gap-0.5 border-b-[3px] border-double pb-1" style={{ borderColor: p }}>{bar(30, d, 3)}{bar(18, p, 2)}</span>{rows}</>,
    corporate: <><span className="flex justify-between pb-1">{bar(20, d, 4)}<span className="h-[10px] w-[20px] rounded-sm" style={{ background: d }} /></span>{rows}</>,
  }[design];
  return <span className="block h-[64px] w-full overflow-hidden rounded-md border border-slate-200 bg-white p-2 dark:border-slate-600">{inner}</span>;
}

// Settings → Company → Document design: layout, colours and font for every printed document.
export default function DocumentDesignCard() {
  const toast = useToast();
  const [catalog, setCatalog] = useState(null);
  const [form, setForm] = useState(null);
  const [previewKey, setPreviewKey] = useState('invoice');
  const [tpl, setTpl] = useState({});
  const [html, setHtml] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    Promise.all([unwrap(api.get('/documents/designs')), unwrap(api.get('/settings/documents')).catch(() => ({}))])
      .then(([c, g]) => {
        const b = g?.branding || {};
        setCatalog(c);
        setForm({
          design: b.design || c.defaults.design,
          primaryColor: b.primaryColor || c.defaults.primaryColor,
          headingColor: b.headingColor || c.defaults.headingColor,
          font: b.font || '',
        });
      })
      .catch(() => setCatalog(false));
  }, []);

  useEffect(() => {
    if (tpl[previewKey]) return;
    unwrap(api.get(`/documents/templates/${previewKey}`)).then((t) => setTpl((x) => ({ ...x, [previewKey]: t }))).catch(() => {});
  }, [previewKey, tpl]);

  const data = useMemo(() => (tpl[previewKey] ? sampleData(tpl[previewKey]) : null), [tpl, previewKey]);

  // Live preview, debounced.
  useEffect(() => {
    if (!form || !data) return undefined;
    const n = ++seq.current;
    const t = setTimeout(() => {
      unwrap(api.post('/documents/preview', { templateKey: previewKey, data, design: { ...form, font: form.font || undefined } }))
        .then((r) => n === seq.current && setHtml(r.html))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [form, data, previewKey]);

  if (catalog === false) return null;
  if (!catalog || !form) return <Card className="mt-4"><div className="flex justify-center p-6"><Spinner /></div></Card>;

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const save = async () => {
    setSaving(true);
    try {
      await saveBranding({ ...form, font: form.font || null });
      setDirty(false);
      toast.success('Document design saved — all new prints use it');
    } catch (err) { toast.error(errorMessage(err)); } finally { setSaving(false); }
  };
  const activePalette = catalog.palettes.find((p) => p.primary.toLowerCase() === form.primaryColor.toLowerCase() && p.heading.toLowerCase() === form.headingColor.toLowerCase());

  return (
    <Card className="mt-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-800 dark:text-slate-100">Document design</h3>
          <p className="text-xs text-slate-500">Layout, colours and type for quotations, invoices, bills, letters and every other printed document.</p>
        </div>
        <button type="button" className="btn-primary" disabled={saving || !dirty} onClick={save}>{saving ? <Spinner className="h-4 w-4" /> : dirty ? 'Save design' : 'Saved'}</button>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="min-w-0 space-y-5">
          <div>
            <p className="label">Layout</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {catalog.designs.map((d) => (
                <button key={d.key} type="button" title={d.description} onClick={() => set({ design: d.key })}
                  className={`rounded-xl border p-2 text-left transition ${form.design === d.key ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'}`}>
                  <LayoutSketch design={d.key} p={form.primaryColor} d={form.headingColor} />
                  <span className="mt-1.5 block text-[13px] font-semibold text-slate-800 dark:text-slate-100">{d.name}</span>
                  <span className="block text-[11px] leading-snug text-slate-400">{d.description}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Colour theme</p>
            <div className="flex flex-wrap gap-2">
              {catalog.palettes.map((p) => (
                <button key={p.key} type="button" onClick={() => set({ primaryColor: p.primary, headingColor: p.heading })} title={p.name}
                  className={`flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs font-medium ${activePalette?.key === p.key ? 'border-brand-500 bg-brand-50 text-brand-900 dark:bg-brand-500/15 dark:text-brand-200' : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>
                  <span className="flex"><span className="h-5 w-5 rounded-l-full" style={{ background: p.primary }} /><span className="h-5 w-5 rounded-r-full" style={{ background: p.heading }} /></span>
                  {p.name}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {[['primaryColor', 'Main colour'], ['headingColor', 'Heading colour']].map(([k, label]) => (
                <div key={k}>
                  <label className="label">{label}</label>
                  <div className="flex items-center gap-2">
                    <input type="color" aria-label={label} className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-600" value={form[k]} onChange={(e) => set({ [k]: e.target.value.toUpperCase() })} />
                    <input className="input font-mono uppercase" maxLength={7} value={form[k]} onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && set({ [k]: e.target.value.toUpperCase() })} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <label className="label">Typeface</label>
            <select className="input" value={form.font} onChange={(e) => set({ font: e.target.value })}>
              <option value="">Automatic (serif for Elegant, clean otherwise)</option>
              {catalog.fonts.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
            </select>
          </div>
        </div>
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-slate-500">Preview</span>
            {PREVIEWS.map((p) => (
              <button key={p.key} type="button" className={`chip ${previewKey === p.key ? 'chip-on' : ''}`} onClick={() => setPreviewKey(p.key)}>{p.label}</button>
            ))}
          </div>
          <div className="relative h-[520px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-900">
            {html ? (
              <iframe title="Document preview" srcDoc={html} sandbox="allow-same-origin" className="absolute left-0 top-0 origin-top-left border-0 bg-white" style={{ width: '166.7%', height: '166.7%', transform: 'scale(0.6)' }} />
            ) : <div className="flex h-full items-center justify-center"><Spinner /></div>}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">Sample data. Your logo, address, GSTIN and bank details appear as saved above.</p>
        </div>
      </div>
    </Card>
  );
}
