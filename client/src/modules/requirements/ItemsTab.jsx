import { useCallback, useEffect, useMemo, useState } from 'react';
import { listRequirements, createRequirement, updateRequirement } from './api';
import api, { unwrap, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Spinner, PageLoader, SearchInput } from '../../components/ui';
import Icon from '../../components/Icon';
import Modal from '../../components/Modal';
import { exportXlsx, templateXlsx, readSheet, cleanRow } from '../../lib/excel';

// Item-wise requirements for a project: what the client wants (brand, size,
// colour, room), how many, by when, and where it stands — from "client to
// choose" to "installed". Linked materials can be requested from the store.

const STATUSES = [
  { key: 'pending', label: 'Client to choose', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200' },
  { key: 'approved', label: 'Approved', cls: 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' },
  { key: 'ordered', label: 'Ordered', cls: 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300' },
  { key: 'delivered', label: 'Delivered', cls: 'bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300' },
  { key: 'installed', label: 'Installed', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' },
];
const S = Object.fromEntries(STATUSES.map((s) => [s.key, s]));
const CATEGORIES = ['Civil', 'Electrical', 'Plumbing', 'Flooring & tiles', 'Doors & windows', 'Paint & finishes', 'Kitchen', 'Sanitary & fittings', 'Furniture', 'Other'];

const COLUMNS = [
  { key: 'item', label: 'Item', required: true, example: 'Vitrified floor tiles', width: 28 },
  { key: 'category', label: 'Category', example: 'Flooring & tiles', width: 18 },
  { key: 'spec', label: 'Brand / specification', aliases: ['Specification', 'Brand', 'Spec'], example: 'Kajaria 600x600, ivory matt', width: 32 },
  { key: 'location', label: 'Room / area', aliases: ['Location', 'Room', 'Area'], example: 'Living + dining', width: 18 },
  { key: 'qty', label: 'Quantity', type: 'number', example: '85' },
  { key: 'unit', label: 'Unit', example: 'sqm' },
  { key: 'budget', label: 'Budget rate', type: 'money', example: '950' },
  { key: 'neededBy', label: 'Needed by', type: 'date' },
  { key: 'status', label: 'Status', options: STATUSES.map((s) => s.label), optionMap: Object.fromEntries(STATUSES.flatMap((s) => [[s.label.toLowerCase().replace(/[^a-z0-9]/g, ''), s.key], [s.key, s.key]])), example: 'Client to choose', value: (r) => S[r.status]?.label || r.status },
  { key: 'notes', label: 'Notes', width: 30 },
];

const newId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const blank = () => ({ id: newId(), item: '', category: '', spec: '', location: '', qty: '', unit: 'nos', budget: '', neededBy: '', status: 'pending', notes: '', materialId: null });

export default function ItemsTab({ projectId, canEdit }) {
  const toast = useToast();
  const { bootstrap, can } = useAuth();
  const materialsOn = (bootstrap?.modules || []).some((m) => m.key === 'materials') && (can('materials.request') || can('materials.manage'));
  const [record, setRecord] = useState(null); // ITEMS requirement row (or false = none yet)
  const [items, setItems] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [materials, setMaterials] = useState([]);
  const [requesting, setRequesting] = useState(false);

  const load = useCallback(async () => {
    const rows = await listRequirements(projectId, 'ITEMS').catch(() => []);
    const r = rows[0] || false;
    setRecord(r);
    setItems(r?.content?.items || []);
    setDirty(false);
  }, [projectId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (materialsOn) api.get('/materials/items').then((r) => setMaterials(r.data.data || [])).catch(() => {}); }, [materialsOn]);

  const set = (id, patch) => { setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x))); setDirty(true); };
  const add = () => { setItems((xs) => [...xs, blank()]); setDirty(true); setFilter('all'); };
  const remove = (id) => { setItems((xs) => xs.filter((x) => x.id !== id)); setDirty(true); };

  const save = async (list = items) => {
    setSaving(true);
    const clean = list.filter((x) => String(x.item || '').trim());
    try {
      if (record) await updateRequirement(record.id, { content: { items: clean } });
      else setRecord(await createRequirement({ projectId, kind: 'ITEMS', title: 'Item requirements', content: { items: clean } }));
      setItems(clean);
      setDirty(false);
      toast.success('Item list saved');
      return true;
    } catch (e) { toast.error(errorMessage(e)); return false; } finally { setSaving(false); }
  };

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((x) => (filter === 'all' || x.status === filter) && (!q || [x.item, x.spec, x.location, x.category].join(' ').toLowerCase().includes(q)));
  }, [items, filter, search]);
  const counts = useMemo(() => Object.fromEntries(STATUSES.map((s) => [s.key, items.filter((x) => x.status === s.key).length])), [items]);
  const budget = items.reduce((t, x) => t + (Number(x.qty) || 0) * (Number(x.budget) || 0), 0);

  const doExport = () => exportXlsx(`item-requirements-${projectId}`, COLUMNS, items, { title: 'Item requirements', sheet: 'Items' });
  const doImport = async (file) => {
    if (!file) return;
    try {
      const { rows, missing } = await readSheet(file, COLUMNS);
      if (missing.length) { toast.error(`Missing column: ${missing.join(', ')}`); return; }
      const good = []; let bad = 0;
      for (const raw of rows) {
        const { value, errors } = cleanRow(raw, COLUMNS);
        if (errors.length) bad += 1; else good.push({ ...blank(), ...value, status: value.status || 'pending' });
      }
      const next = [...items, ...good];
      setItems(next);
      if (good.length) await save(next);
      toast.success(`Added ${good.length} item${good.length === 1 ? '' : 's'}${bad ? ` · ${bad} skipped (missing item name or bad values)` : ''}`);
    } catch (e) { toast.error(e.message); }
  };

  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectedItems = items.filter((x) => selected.has(x.id));

  if (record === null) return <PageLoader />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button className={`chip ${filter === 'all' ? 'chip-on' : ''}`} onClick={() => setFilter('all')}>All {items.length}</button>
          {STATUSES.map((s) => <button key={s.key} className={`chip ${filter === s.key ? 'chip-on' : ''}`} onClick={() => setFilter(s.key)}>{s.label} {counts[s.key]}</button>)}
        </div>
        <SearchInput className="ml-auto w-48" placeholder="Search items…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && <button className="btn-primary btn-sm" onClick={add}><Icon name="add" className="h-4 w-4" /> Add item</button>}
        <button className="btn-secondary btn-sm" onClick={doExport} disabled={!items.length}><Icon name="download" className="h-4 w-4" /> Export</button>
        {canEdit && (
          <>
            <label className="btn-secondary btn-sm cursor-pointer"><Icon name="upload" className="h-4 w-4" /> Import<input type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { doImport(e.target.files?.[0]); e.target.value = ''; }} /></label>
            <button className="btn-ghost btn-sm" onClick={() => templateXlsx('item-requirements-template', COLUMNS)}>Template</button>
          </>
        )}
        {materialsOn && selectedItems.length > 0 && <button className="btn-secondary btn-sm" onClick={() => setRequesting(true)}><Icon name="materials" className="h-4 w-4" /> Request {selectedItems.length} from store</button>}
        {budget > 0 && <span className="ml-auto text-xs text-slate-500">Budget: <b className="text-slate-800 dark:text-slate-100">₹{budget.toLocaleString('en-IN')}</b></span>}
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-600">
          <p className="font-medium text-slate-700 dark:text-slate-200">No item requirements yet</p>
          <p className="mt-1 text-sm text-slate-500">List what the client wants — tiles, fittings, doors, paint shades, switches — with brand, quantity, room and status. Or import them from Excel.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="table-base text-[13px]">
            <thead className="table-head">
              <tr>
                {materialsOn && <th className="w-8" />}
                <th className="min-w-[12rem]">Item</th><th className="min-w-[14rem]">Brand / specification</th><th>Room / area</th>
                <th className="text-right">Qty</th><th>Unit</th><th className="text-right">Budget rate</th><th>Needed by</th><th>Status</th>{materialsOn && <th>Material</th>}<th className="min-w-[10rem]">Notes</th>{canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {shown.map((x) => {
                const ro = !canEdit;
                const cell = (k, cls = '', type = 'text') => <input className={`input py-1 text-[13px] ${cls}`} type={type} value={x[k] ?? ''} readOnly={ro} onChange={(e) => set(x.id, { [k]: e.target.value })} />;
                const late = x.neededBy && x.status !== 'installed' && x.status !== 'delivered' && new Date(x.neededBy) < new Date(new Date().toDateString());
                return (
                  <tr key={x.id}>
                    {materialsOn && <td><input type="checkbox" checked={selected.has(x.id)} onChange={() => toggle(x.id)} aria-label="Select" /></td>}
                    <td>
                      {cell('item', 'font-medium')}
                      <select className="mt-1 w-full bg-transparent text-[11px] text-slate-500 outline-none" value={x.category || ''} disabled={ro} onChange={(e) => set(x.id, { category: e.target.value })}>
                        <option value="">Category…</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}{x.category && !CATEGORIES.includes(x.category) && <option>{x.category}</option>}
                      </select>
                    </td>
                    <td>{cell('spec')}</td>
                    <td>{cell('location', 'w-32')}</td>
                    <td>{cell('qty', 'w-20 text-right', 'number')}</td>
                    <td>{cell('unit', 'w-16')}</td>
                    <td>{cell('budget', 'w-24 text-right', 'number')}</td>
                    <td><input type="date" className={`input w-36 py-1 text-[13px] ${late ? 'border-red-300 text-red-700' : ''}`} value={x.neededBy || ''} readOnly={ro} onChange={(e) => set(x.id, { neededBy: e.target.value })} title={late ? 'Past the needed-by date' : ''} /></td>
                    <td>
                      <select className={`rounded-full border-0 px-2 py-1 text-[11.5px] font-semibold ${S[x.status]?.cls || ''}`} value={x.status} disabled={ro} onChange={(e) => set(x.id, { status: e.target.value })}>
                        {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                    </td>
                    {materialsOn && (
                      <td>
                        <select className="input w-40 py-1 text-[12px]" value={x.materialId || ''} disabled={ro} onChange={(e) => set(x.id, { materialId: e.target.value ? Number(e.target.value) : null })}>
                          <option value="">Not linked</option>
                          {materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
                        </select>
                      </td>
                    )}
                    <td>{cell('notes')}</td>
                    {canEdit && <td><button className="btn-ghost btn-sm text-red-600" onClick={() => remove(x.id)} aria-label="Remove"><Icon name="trash" className="h-4 w-4" /></button></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canEdit && dirty && (
        <div className="sticky bottom-0 flex items-center justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 p-2 shadow-pop dark:border-slate-700 dark:bg-slate-800/95">
          <span className="mr-auto pl-2 text-sm text-slate-500">Unsaved changes</span>
          <button className="btn-secondary btn-sm" onClick={load} disabled={saving}>Discard</button>
          <button className="btn-primary btn-sm" onClick={() => save()} disabled={saving}>{saving ? <Spinner className="h-4 w-4" /> : 'Save list'}</button>
        </div>
      )}

      {requesting && (
        <RequestModal projectId={projectId} items={selectedItems} materials={materials}
          onClose={() => setRequesting(false)}
          onDone={async () => {
            setRequesting(false);
            const next = items.map((x) => (selected.has(x.id) && x.materialId && ['pending', 'approved'].includes(x.status) ? { ...x, status: 'ordered' } : x));
            setSelected(new Set());
            await save(next);
          }} />
      )}
    </div>
  );
}

function RequestModal({ projectId, items, materials, onClose, onDone }) {
  const toast = useToast();
  const linked = items.filter((x) => x.materialId);
  const [qty, setQty] = useState(() => Object.fromEntries(linked.map((x) => [x.id, x.qty || ''])));
  const [busy, setBusy] = useState(false);
  const name = (id) => materials.find((m) => m.id === id);
  const send = async () => {
    const lines = linked.map((x) => ({ materialId: x.materialId, quantity: Number(qty[x.id]) })).filter((l) => l.quantity > 0);
    if (!lines.length) { toast.error('Enter a quantity'); return; }
    setBusy(true);
    try {
      await unwrap(api.post('/materials/requests', { projectId: Number(projectId), items: lines, notes: `From item requirements: ${linked.map((x) => x.item).join(', ')}`.slice(0, 1900) }));
      toast.success('Material request sent to the store');
      onDone();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Request from store"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={send} disabled={busy || !linked.length}>{busy ? <Spinner className="h-4 w-4" /> : 'Send request'}</button></>}>
      {!linked.length ? <p className="text-sm text-slate-600">Link the selected items to a material first (the “Material” column).</p> : (
        <div className="space-y-2">
          {items.length > linked.length && <p className="text-xs text-amber-700">{items.length - linked.length} selected item(s) are not linked to a material and are left out.</p>}
          {linked.map((x) => (
            <div key={x.id} className="flex items-center gap-3">
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{x.item}</p><p className="truncate text-xs text-slate-500">{name(x.materialId)?.name}{x.spec ? ` · ${x.spec}` : ''}</p></div>
              <input type="number" min="0" className="input w-24 text-right" value={qty[x.id]} onChange={(e) => setQty({ ...qty, [x.id]: e.target.value })} />
              <span className="w-12 text-xs text-slate-500">{name(x.materialId)?.unit}</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
