import { useEffect, useState, useCallback } from 'react';
import ExcelMenu from '../../components/ExcelTools';
import { useNavigate } from 'react-router-dom';
import { listClients, updateClient, deleteClient, createClient } from './api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import { errorMessage } from '../../lib/api';
import { PageHeader, Card, Spinner, EmptyState, Pagination, Alert, PageLoader, SearchInput, Toolbar } from '../../components/ui';
import Modal from '../../components/Modal';

const blankForm = { contactPerson: '', phone: '', email: '', address: '', gstNumber: '' };

export default function ClientsPage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ items: [], meta: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // { id, name, form }
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setResult(await listClients({ page, search: search || undefined }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    load();
  }, [load]);

  const openEdit = (c) => setModal({
    id: c.id,
    name: c.name,
    form: {
      contactPerson: c.contactPerson || '',
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      gstNumber: c.gstNumber || '',
    },
  });
  const setField = (k, v) => setModal((m) => ({ ...m, form: { ...m.form, [k]: v } }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (modal.id) {
        await updateClient(modal.id, modal.form);
        toast.success('Client updated');
      } else {
        const c = await createClient(modal.form);
        toast.success('Client added');
        navigate(`/clients/${c.id}`);
      }
      setModal(null);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (c) => {
    const ok = await confirm({ title: 'Delete client?', message: `Remove ${c.name} from the client directory.`, confirmLabel: 'Delete' });
    if (!ok) return;
    try {
      await deleteClient(c.id);
      toast.success('Client deleted');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const initials = (n) => (n || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div>
      <PageHeader
        title="Clients"
        subtitle="Everyone you build for, with their projects and contact details"
        actions={(
          <>
            <ExcelMenu dataset="clients" onImported={load} />
            {can('clients.update') && <button className="btn-primary" onClick={() => setModal({ id: null, name: '', form: { ...blankForm, name: '' } })}>+ Add client</button>}
          </>
        )}
      />

      <Toolbar>
        <SearchInput placeholder="Search name, phone or email…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      </Toolbar>

      {error && <Alert>{error}</Alert>}

      <Card className="!p-0 overflow-hidden">
        {loading && !result.items.length ? (
          <PageLoader />
        ) : result.items.length === 0 ? (
          <div className="p-6"><EmptyState title={search ? 'No clients match' : 'No clients yet'} hint={search ? 'Try another name or number.' : 'Add a client here, or they are added automatically when you create a project.'} /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead className="table-head">
                <tr>
                  <th>Client</th>
                  <th>Phone</th>
                  <th className="hidden md:table-cell">Email</th>
                  <th className="hidden lg:table-cell">GST</th>
                  <th>Projects</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60" onClick={() => navigate(`/clients/${c.id}`)}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{initials(c.name)}</span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-800 dark:text-slate-100">{c.name}</p>
                          {c.contactPerson && <p className="truncate text-xs text-slate-500">{c.contactPerson}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-slate-600 dark:text-slate-300">{c.phone || '—'}</td>
                    <td className="hidden text-slate-600 md:table-cell dark:text-slate-300">{c.email || '—'}</td>
                    <td className="hidden text-slate-600 lg:table-cell dark:text-slate-300">{c.gstNumber || '—'}</td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {c.activeProjects > 0 && <span className="badge bg-blue-50 text-blue-700">{c.activeProjects} active</span>}
                        {c.completedProjects > 0 && <span className="badge bg-emerald-50 text-emerald-700">{c.completedProjects} done</span>}
                        {!c.totalProjects && <span className="text-xs text-slate-400">None yet</span>}
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                      {can('clients.update') && <button className="pill-edit" onClick={() => openEdit(c)}>Edit</button>}
                      {can('clients.delete') && <button className="pill-delete ml-2" onClick={() => remove(c)}>Delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Pagination meta={result.meta} onPage={setPage} />

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.id ? `Edit ${modal.name}` : 'Add client'}
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button className="btn-primary" form="client-form" disabled={saving}>{saving ? <Spinner className="h-4 w-4" /> : 'Save'}</button>
          </>
        }
      >
        {modal && (
          <form id="client-form" onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!modal.id && (
              <div className="sm:col-span-2">
                <label className="label" htmlFor="cl-name">Client name *</label>
                <input id="cl-name" className="input" required autoFocus placeholder="e.g., Sharma Residence or Green Park Ltd" value={modal.form.name} onChange={(e) => setField('name', e.target.value)} />
              </div>
            )}
            <div>
              <label className="label">Contact Person</label>
              <input className="input" value={modal.form.contactPerson} onChange={(e) => setField('contactPerson', e.target.value)} />
            </div>
            <div>
              <label className="label">Phone</label>
              <input className="input" value={modal.form.phone} onChange={(e) => setField('phone', e.target.value)} />
            </div>
            <div>
              <label className="label">Email</label>
              <input type="email" className="input" value={modal.form.email} onChange={(e) => setField('email', e.target.value)} />
            </div>
            <div>
              <label className="label">GST Number</label>
              <input className="input" value={modal.form.gstNumber} onChange={(e) => setField('gstNumber', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Address</label>
              <textarea className="input" rows={2} value={modal.form.address} onChange={(e) => setField('address', e.target.value)} />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
