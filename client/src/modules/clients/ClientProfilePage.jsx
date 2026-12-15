import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { getClient, updateClient } from './api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { errorMessage } from '../../lib/api';
import { formatMoney, formatDate } from '../../lib/format';
import { PageHeader, Card, PageLoader, Alert, StatusBadge, Stat } from '../../components/ui';
import Modal from '../../components/Modal';
import Icon from '../../components/Icon';
import { ClientAccount, ClientNotes, ClientDocuments } from './ClientExtras';

function Info({ label, value }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="min-w-0 break-words font-medium text-slate-700 dark:text-slate-200">{value || '—'}</span>
    </div>
  );
}

const EDIT_FIELDS = [
  ['contactPerson', 'Contact Person', 'e.g., Ramesh Kumar'],
  ['phone', 'Phone', 'e.g., +91 98765 43210'],
  ['email', 'Email', 'e.g., client@example.com'],
  ['gstNumber', 'GST Number', 'e.g., 22AAAAA0000A1Z5'],
  ['address', 'Address', 'e.g., 123 MG Road, Siwan'],
];

export default function ClientProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { bootstrap, can } = useAuth();
  const toast = useToast();
  const currency = bootstrap?.company?.currency || 'INR';
  const statuses = bootstrap?.settings?.projects?.statuses || [];
  const statusLabel = (key) => statuses.find((s) => s.key === key)?.label || key;

  const [client, setClient] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    getClient(id).then(setClient).catch((err) => setError(errorMessage(err)));
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateClient(id, edit);
      toast.success('Client updated');
      setEdit(null);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (error) return <Alert>{error}</Alert>;
  if (!client) return <PageLoader className="min-h-[50vh]" />;

  return (
    <div>
      <PageHeader
        back="/clients"
        title={client.name}
        subtitle={[client.contactPerson, client.phone].filter(Boolean).join(' · ') || 'Client profile'}
        actions={(
          <>
            {can('documents.create') && <Link to={`/documents/new?clientId=${client.id}`} className="btn-secondary"><Icon name="documents" className="h-4 w-4" /> New document</Link>}
            {can('projects.create') && <Link to={`/projects/new?clientId=${client.id}`} className="btn-secondary"><Icon name="add" className="h-4 w-4" /> New project</Link>}
            {can('clients.update') && (
              <button className="btn-primary" onClick={() => setEdit({ contactPerson: client.contactPerson || '', phone: client.phone || '', email: client.email || '', gstNumber: client.gstNumber || '', address: client.address || '' })}>
                <Icon name="edit" className="h-4 w-4" /> Edit
              </button>
            )}
          </>
        )}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Contact</h3>
          <div className="space-y-2">
            <Info label="Contact person" value={client.contactPerson} />
            <Info label="Phone" value={client.phone} />
            <Info label="Email" value={client.email} />
            <Info label="GST number" value={client.gstNumber} />
            <Info label="Address" value={client.address} />
          </div>
        </Card>
        <div className="grid grid-cols-3 gap-3 lg:col-span-2 lg:content-start">
          <Stat label="Total projects" value={client.totalProjects} />
          <Stat label="Active" value={client.activeProjects} tone="info" />
          <Stat label="Completed" value={client.completedProjects} tone="success" />
        </div>
      </div>

      <ClientAccount clientId={Number(id)} />

      <Card className="mt-6 !p-0 overflow-hidden">
        <div className="section-head border-b border-slate-200 dark:border-slate-700"><h3 className="section-title">Projects</h3></div>
        {client.projects.length === 0 ? (
          <p className="p-6 text-sm text-slate-400">No projects.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">Project</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {client.projects.map((p) => (
                  <tr key={p.id} className="cursor-pointer hover:bg-cream-100" onClick={() => navigate(`/projects/${p.id}`)}>
                    <td className="px-4 py-3 font-medium text-brand-700 dark:text-brand-300">{p.referenceNumber}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{p.name}</td>
                    <td className="px-4 py-3 text-slate-600">{formatMoney(p.projectAmount, currency)}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(p.agreementDate)}</td>
                    <td className="px-4 py-3"><StatusBadge status={p.status} label={statusLabel(p.status)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ClientNotes clientId={Number(id)} />
      <ClientDocuments clientId={Number(id)} />

      <Modal
        open={Boolean(edit)}
        onClose={() => setEdit(null)}
        title="Edit Client"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button>
            <button className="btn-primary" form="client-form" disabled={saving}>Save</button>
          </>
        }
      >
        {edit && (
          <form id="client-form" onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {EDIT_FIELDS.map(([key, label, placeholder]) => (
              <div key={key} className={key === 'address' ? 'sm:col-span-2' : ''}>
                <label className="label">{label}</label>
                <input className="input" placeholder={placeholder} value={edit[key]} onChange={(e) => setEdit((s) => ({ ...s, [key]: e.target.value }))} />
              </div>
            ))}
          </form>
        )}
      </Modal>
    </div>
  );
}
