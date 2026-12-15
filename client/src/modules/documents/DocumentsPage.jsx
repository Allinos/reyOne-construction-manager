import { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import { errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { PageHeader, Spinner, EmptyState, Pagination, Alert, Tabs, PageLoader, SearchInput } from '../../components/ui';
import Icon from '../../components/Icon';
import Select from '../../components/Select';
import { getCatalog, getTemplate, previewDocument, listDocuments, renderDocument, deleteDocument, getProjectForDocs, getClientForDocs } from './api';
import { printHtml } from './print';
import PreviewModal, { sampleData } from './PreviewModal';
import ShareModal from './ShareModal';

// Thumbnail background + accent per category.
const THUMB = [['#FFF4D6', '#2F5BCB'], ['#E8EFFE', '#1D4ED8'], ['#E8F6EC', '#15803D'], ['#F3E8FD', '#7E22CE'], ['#FDEDE4', '#C2410C'], ['#ECE6DA', '#4A2700']];

// Template gallery shown in the "New document" tab.
function TemplateGallery({ catalog, canCreate, onUse, onPreview }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const q = search.trim().toLowerCase();
  const list = catalog.templates.filter((t) =>
    (!category || t.category === category) && (!q || `${t.name} ${t.description || ''}`.toLowerCase().includes(q)));
  const catIdx = (key) => Math.max(0, catalog.categories.findIndex((c) => c.key === key));
  const count = (key) => catalog.templates.filter((t) => !key || t.category === key).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput className="min-w-[220px] flex-1" placeholder="Search templates — invoice, work order, DPR…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="scroll-thin mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {[{ key: '', label: 'All' }, ...catalog.categories].map((c) => (
          <button
            key={c.key || 'all'}
            onClick={() => setCategory(c.key)}
            className={`chip shrink-0 ${category === c.key ? 'chip-on' : ''}`}
          >
            {c.label}<span className="opacity-60">{count(c.key)}</span>
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <EmptyState title="No templates match" hint="Try a different search or category." />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((t) => (
            <div key={t.key} className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-pop">
              <button className="relative grid h-[118px] place-items-center" style={{ background: THUMB[catIdx(t.category) % THUMB.length][0] }} onClick={() => onPreview(t)} title="Preview" aria-label={`Preview ${t.name}`}>
                <span className="mt-6 grid h-[100px] w-[84px] content-start gap-[5px] rounded-t-md bg-white px-2 py-2.5 shadow-[0_4px_14px_rgba(0,0,0,.08)] dark:bg-slate-800">
                  <span className="h-[5px] w-2/5 rounded" style={{ background: THUMB[catIdx(t.category) % THUMB.length][1] }} />
                  <span className="h-[3px] rounded bg-slate-200 dark:bg-slate-600" />
                  <span className="h-[3px] w-[70%] rounded bg-slate-200 dark:bg-slate-600" />
                  <span className="mt-1 h-4 rounded-sm border border-slate-200 bg-slate-50 dark:border-slate-600 dark:bg-slate-700" />
                  <span className="ml-auto h-[3px] w-1/2 rounded opacity-60" style={{ background: THUMB[catIdx(t.category) % THUMB.length][1] }} />
                </span>
                <span className="badge absolute left-2.5 top-2.5 bg-white/90 text-slate-600 dark:bg-slate-800/90 dark:text-slate-300">{catalog.categories.find((c) => c.key === t.category)?.label || t.category}</span>
              </button>
              <div className="flex flex-1 flex-col px-3.5 py-3">
                <p className="font-semibold text-slate-900 dark:text-white">{t.name}</p>
                <p className="mt-0.5 line-clamp-2 min-h-[2.25rem] text-xs leading-[1.125rem] text-slate-400">{t.description}</p>
                <div className="mt-2.5 flex gap-2">
                  <button className="btn-secondary btn-sm flex-1" onClick={() => onPreview(t)}><Icon name="eye" className="h-3.5 w-3.5" /> Preview</button>
                  {canCreate && <button className="btn-primary btn-sm flex-1" onClick={() => onUse(t)}>Create</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function DocumentsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'documents';
  const setTab = (t) => setParams((prev) => { const n = new URLSearchParams(prev); if (t === 'documents') n.delete('tab'); else n.set('tab', t); return n; }, { replace: true });
  const [catalog, setCatalog] = useState({ categories: [], templates: [] });
  const navigate = useNavigate();
  // Coming from a project / client page: keep who the new document is for.
  const [forName, setForName] = useState('');
  useEffect(() => {
    const pid = params.get('projectId');
    const cid = params.get('clientId');
    if (pid) getProjectForDocs(pid).then((p) => setForName(p?.name || ''));
    else if (cid) getClientForDocs(cid).then((c) => setForName(c?.name || ''));
    else setForName('');
  }, [params]);
  const forQuery = ['projectId', 'clientId', 'vendorId'].filter((k) => params.get(k)).map((k) => `&${k}=${params.get(k)}`).join('');
  const [preview, setPreview] = useState(null); // { title, load, template? }
  const [sharing, setSharing] = useState(null);

  const [docs, setDocs] = useState({ items: [], meta: null });
  const [filters, setFilters] = useState({ search: '', category: '', page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const canCreate = can('documents.create');

  useEffect(() => {
    getCatalog().then(setCatalog).catch((err) => setError(errorMessage(err)));
  }, []);

  const loadDocs = useCallback(async (params) => {
    setLoading(true);
    try {
      const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
      setDocs(await listDocuments(clean));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadDocs(filters); }, [filters, loadDocs]);

  const catLabel = (key) => catalog.categories.find((c) => c.key === key)?.label || key;
  const tplName = useMemo(() => Object.fromEntries(catalog.templates.map((t) => [t.key, t.name])), [catalog]);

  const previewTemplate = (t) => setPreview({
    title: `Preview · ${t.name}`,
    template: t,
    load: async () => previewDocument(t.key, sampleData(await getTemplate(t.key))),
  });
  const previewDoc = (row) => setPreview({ title: row.title, load: () => renderDocument(row.id), doc: row });

  const printDoc = async (row) => {
    try {
      const { html } = await renderDocument(row.id);
      printHtml(html);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const removeDoc = async (row) => {
    const ok = await confirm({ title: 'Delete document?', message: `Remove "${row.title}".`, confirmLabel: 'Delete' });
    if (!ok) return;
    try {
      await deleteDocument(row.id);
      toast.success('Deleted');
      loadDocs(filters);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const useTemplate = (t) => { setPreview(null); navigate(`/documents/new?template=${t.key}${forQuery}`); };

  return (
    <div>
      <PageHeader
        title="Documents"
        subtitle="Invoices, quotations, agreements, work orders, site reports and letters — created from ready templates"
        actions={canCreate && (
          <button className="btn-primary" onClick={() => setTab('templates')}>
            <Icon name="add" className="h-4 w-4" /> New document
          </button>
        )}
      />
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      <Tabs
        tabs={[
          { key: 'documents', label: 'My documents', count: docs.meta?.total },
          { key: 'templates', label: 'New document from template', count: catalog.templates.length },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'templates' && forName && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-800 dark:border-slate-600 dark:bg-slate-800 dark:text-brand-300">
          <Icon name="documents" className="h-4 w-4" />
          <span>Pick a template — the document will be for <b>{forName}</b>.</span>
          <button className="ml-auto text-xs font-medium hover:underline" onClick={() => setParams({ tab: 'templates' }, { replace: true })}>Change</button>
        </div>
      )}
      {tab === 'templates' ? (
        <TemplateGallery catalog={catalog} canCreate={canCreate} onUse={useTemplate} onPreview={previewTemplate} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <SearchInput className="min-w-[220px] flex-1" placeholder="Search by title or reference…" value={filters.search} onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value, page: 1 }))} />
            <Select className="input w-auto" value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value, page: 1 }))}>
              <option value="">All categories</option>
              {catalog.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </Select>
          </div>

          <div className="card overflow-hidden">
            {loading ? (
              <PageLoader />
            ) : docs.items.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title={filters.search || filters.category ? 'No documents match' : 'No documents yet'}
                  hint={canCreate ? 'Open "New document from template", pick a template and fill it in.' : undefined}
                />
                {canCreate && !filters.search && !filters.category && <div className="mt-3 flex justify-center"><button className="btn-primary" onClick={() => setTab('templates')}>Browse templates</button></div>}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead className="table-head">
                    <tr>
                      <th>Document</th>
                      <th>For</th>
                      <th>Category</th>
                      <th>Date</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.items.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td>
                          <button className="text-left font-medium text-slate-800 hover:text-brand-600 dark:text-slate-100" onClick={() => previewDoc(d)}>{d.title}</button>
                          <p className="text-xs text-slate-400">{tplName[d.templateKey] || d.templateKey}{d.reference ? ` · ${d.reference}` : ''}</p>
                        </td>
                        <td className="text-slate-600 dark:text-slate-300">
                          {d.vendorName ? <p>{d.vendorName}<span className="block text-xs text-slate-400">Vendor</span></p> : d.projectName || d.clientName ? (
                            <>
                              <p>{d.projectName || d.clientName}</p>
                              {d.projectName && d.clientName && <p className="text-xs text-slate-400">{d.clientName}</p>}
                            </>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="text-slate-500">{catLabel(d.category)}</td>
                        <td className="whitespace-nowrap text-slate-500">{formatDate(d.createdAt)}</td>
                        <td>
                          <div className="flex justify-end gap-1">
                            <button className="btn-ghost btn-sm" onClick={() => previewDoc(d)} title="Preview" aria-label="Preview"><Icon name="eye" className="h-4 w-4" /></button>
                            <button className="btn-ghost btn-sm" onClick={() => printDoc(d)} title="Print / PDF" aria-label="Print"><Icon name="print" className="h-4 w-4" /></button>
                            <button className="btn-ghost btn-sm text-emerald-700" onClick={() => setSharing(d)} title="Share on WhatsApp" aria-label="Share on WhatsApp"><Icon name="whatsapp" className="h-4 w-4" /></button>
                            {canCreate && <button className="btn-ghost btn-sm" onClick={() => navigate(`/documents/new?copy=${d.id}`)} title="Duplicate" aria-label="Duplicate"><Icon name="copy" className="h-4 w-4" /></button>}
                            {can('documents.update') && (
                              <button className="btn-ghost btn-sm" onClick={() => navigate(`/documents/${d.id}/edit`)} title="Edit" aria-label="Edit"><Icon name="edit" className="h-4 w-4" /></button>
                            )}
                            {can('documents.delete') && (
                              <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => removeDoc(d)} title="Delete" aria-label="Delete"><Icon name="trash" className="h-4 w-4" /></button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <Pagination meta={docs.meta} onPage={(page) => setFilters((f) => ({ ...f, page }))} />
        </>
      )}

      <PreviewModal
        open={Boolean(preview)}
        title={preview?.title}
        load={preview?.load || (() => Promise.resolve({ html: '' }))}
        onClose={() => setPreview(null)}
        actions={
          preview?.template && canCreate ? (
            <button className="btn-primary" onClick={() => useTemplate(preview.template)}>Use this template</button>
          ) : preview?.doc ? (
            <>
              <button className="btn-secondary" onClick={() => { setSharing(preview.doc); setPreview(null); }}><Icon name="whatsapp" className="h-4 w-4" /> Share</button>
              {can('documents.update') && <button className="btn-primary" onClick={() => { navigate(`/documents/${preview.doc.id}/edit`); setPreview(null); }}>Edit</button>}
            </>
          ) : null
        }
      />
      {sharing && <ShareModal doc={sharing} onClose={() => setSharing(null)} />}

    </div>
  );
}
