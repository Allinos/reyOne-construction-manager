import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { unwrap, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import { formatMoney, formatDate, localDate, localMonth, toAmount } from '../../lib/format';
import { PageHeader, Card, Spinner, EmptyState, Alert, Stat } from '../../components/ui';
import Modal from '../../components/Modal';
import Select from '../../components/Select';
import Attachments from '../../components/Attachments';

const listEntries = (params) => unwrap(api.get('/finance/petty-cash', { params }));
const entryProjects = () => unwrap(api.get('/finance/petty-cash/projects'));
const saveEntry = (id, body) => unwrap(id ? api.patch(`/finance/petty-cash/${id}`, body) : api.post('/finance/petty-cash', body));
const removeEntry = (id) => unwrap(api.delete(`/finance/petty-cash/${id}`));
const checkEntry = (id, checked) => unwrap(api.post(`/finance/petty-cash/${id}/check`, { checked }));

const blank = () => ({ projectId: '', category: '', amount: '', date: localDate(), paidTo: '', notes: '' });

// Petty cash: small site spends entered by site staff, checked by accounts.
export default function SiteExpensesPage() {
  const { bootstrap, user, can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const currency = bootstrap?.company?.currency || 'INR';
  const isAccounts = can('finance.read');
  const canCheck = can('finance.update');
  const canEnter = can('finance.petty_cash') || can('finance.create');

  const [month, setMonth] = useState(localMonth());
  const [status, setStatus] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [projects, setProjects] = useState([]);
  const [form, setForm] = useState(null); // { id?, ...fields }
  const [saved, setSaved] = useState(null); // entry just saved → add bill photo
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(() => {
    setError('');
    listEntries({ month, ...(status ? { status } : {}) }).then(setData).catch((e) => setError(errorMessage(e)));
  }, [month, status]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (canEnter) entryProjects().then(setProjects).catch(() => {}); }, [canEnter]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const open = (row) => {
    setFormError('');
    setForm(row
      ? { id: row.id, projectId: String(row.projectId), category: row.category, amount: row.amount, date: row.date.slice(0, 10), paidTo: row.paidTo || '', notes: row.notes || '' }
      : { ...blank(), projectId: projects.length === 1 ? String(projects[0].id) : '' });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.projectId || !form.category) {
      setFormError('Choose the project and what the money was spent on.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const body = {
        projectId: Number(form.projectId),
        category: form.category,
        amount: toAmount(form.amount),
        date: form.date,
        paidTo: form.paidTo || null,
        notes: form.notes || null,
      };
      const row = await saveEntry(form.id, body);
      toast.success(form.id ? 'Site expense updated' : 'Site expense saved');
      setForm(null);
      if (!form.id) setSaved(row);
      load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (row) => {
    if (!(await confirm({ title: 'Delete this site expense?', message: `${row.category} · ${formatMoney(row.amount, currency)} on ${formatDate(row.date)}`, confirmLabel: 'Delete' }))) return;
    try {
      await removeEntry(row.id);
      toast.success('Deleted');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const toggleCheck = async (row) => {
    try {
      await checkEntry(row.id, !row.reviewedAt);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const mine = (row) => row.createdById === user?.id;
  const editableByMe = (row) => canCheck || (mine(row) && !row.reviewedAt);
  const items = data?.items || [];
  const limitText = data?.limit ? `Up to ${formatMoney(data.limit, currency)} per entry` : 'No per-entry limit';

  return (
    <div>
      <PageHeader
        title="Site expenses"
        subtitle={isAccounts ? 'Petty cash spent at sites. Tick each entry once you have seen the bill.' : `Small spends at your sites, paid from ${data?.account || 'petty cash'}. ${limitText}.`}
        actions={canEnter && <button className="btn-primary" onClick={() => open(null)} disabled={!projects.length} title={projects.length ? '' : 'You are not assigned to any running project'}>Add site expense</button>}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label={isAccounts ? 'Spent this month' : 'You spent this month'} value={data ? formatMoney(data.total, currency) : '—'} />
        <Stat label="Not yet checked" value={data ? formatMoney(data.pendingTotal, currency) : '—'} tone={data && Number(data.pendingTotal) > 0 ? 'warning' : 'neutral'} />
        <div className="hidden sm:block"><Stat label="Entries" value={data ? items.length : '—'} /></div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input type="month" className="input w-44" value={month} max={localMonth()} onChange={(e) => setMonth(e.target.value || localMonth())} aria-label="Month" />
        <Select className="input w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All entries</option>
          <option value="pending">Not checked</option>
          <option value="checked">Checked</option>
        </Select>
      </div>

      {error && <Alert>{error}</Alert>}
      {!canEnter || projects.length || !data ? null : (
        <Alert type="info">You can add site expenses once you are assigned to a running project.</Alert>
      )}

      <Card className="!p-0 overflow-hidden">
        {!data && !error ? (
          <div className="flex justify-center p-10"><Spinner /></div>
        ) : items.length === 0 ? (
          <div className="p-6"><EmptyState title="No site expenses this month" hint={canEnter ? 'Tea, auto fare, small hardware — add them here the same day, with a photo of the bill.' : undefined} /></div>
        ) : (
          <>
          {/* Phones: one card per entry */}
          <ul className="divide-y divide-cream-200 sm:hidden dark:divide-slate-700">
            {items.map((x) => (
              <li key={x.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{x.category}{x.paidTo ? ` · ${x.paidTo}` : ''}</p>
                    <p className="text-xs text-slate-500">{x.projectName} · {formatDate(x.date)}{isAccounts && x.createdByName ? ` · ${x.createdByName}` : ''}</p>
                    {x.notes && <p className="mt-0.5 text-xs text-slate-400">{x.notes}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{formatMoney(x.amount, currency)}</p>
                    {x.reviewedAt
                      ? <span className="badge bg-green-100 text-green-700">Checked</span>
                      : <span className="badge bg-amber-100 text-amber-700">Not checked</span>}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button className="pill bg-cream-200 text-slate-600 hover:bg-cream-300" onClick={() => setSaved(x)}>Bill</button>
                  {canCheck && <button className="pill bg-brand-100 text-brand-800 hover:bg-brand-200" onClick={() => toggleCheck(x)}>{x.reviewedAt ? 'Uncheck' : 'Mark checked'}</button>}
                  {editableByMe(x) && <button className="pill-edit" onClick={() => open(x)}>Edit</button>}
                  {editableByMe(x) && <button className="pill-delete" onClick={() => remove(x)}>Delete</button>}
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-left text-slate-500 dark:bg-slate-800">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Project</th>
                  <th className="px-4 py-3 font-medium">For</th>
                  {isAccounts && <th className="px-4 py-3 font-medium">Entered by</th>}
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200 dark:divide-slate-700">
                {items.map((x) => (
                  <tr key={x.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatDate(x.date)}</td>
                    <td className="px-4 py-3">
                      <Link to={`/projects/${x.projectId}`} className="font-medium text-slate-800 hover:underline dark:text-slate-100">{x.projectName || `Project #${x.projectId}`}</Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      <span className="block">{x.category}{x.paidTo ? ` · ${x.paidTo}` : ''}</span>
                      {x.notes && <span className="block text-xs text-slate-400">{x.notes}</span>}
                    </td>
                    {isAccounts && <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{x.createdByName || '—'}</td>}
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-800 dark:text-slate-100">{formatMoney(x.amount, currency)}</td>
                    <td className="px-4 py-3">
                      {x.reviewedAt
                        ? <span className="badge bg-green-100 text-green-700" title={x.reviewedByName ? `Checked by ${x.reviewedByName}` : ''}>Checked</span>
                        : <span className="badge bg-amber-100 text-amber-700">Not checked</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button className="pill mr-2 bg-cream-200 text-slate-600 hover:bg-cream-300" onClick={() => setSaved(x)}>Bill</button>
                      {canCheck && (
                        <button className="pill mr-2 bg-brand-100 text-brand-800 hover:bg-brand-200" onClick={() => toggleCheck(x)}>{x.reviewedAt ? 'Uncheck' : 'Mark checked'}</button>
                      )}
                      {editableByMe(x) && <button className="pill-edit" onClick={() => open(x)}>Edit</button>}
                      {editableByMe(x) && <button className="pill-delete ml-2" onClick={() => remove(x)}>Delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title={form?.id ? 'Edit site expense' : 'Add site expense'}
        footer={(
          <>
            <button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button>
            <button className="btn-primary" form="pc-form" disabled={saving}>{saving ? <Spinner className="h-4 w-4" /> : 'Save'}</button>
          </>
        )}
      >
        {form && (
          <form id="pc-form" onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {formError && <div className="sm:col-span-2"><Alert>{formError}</Alert></div>}
            <div className="sm:col-span-2">
              <label className="label" htmlFor="pc-project">Project</label>
              <Select id="pc-project" className="input" value={form.projectId} onChange={(e) => set('projectId', e.target.value)} required>
                <option value="">Select…</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="label" htmlFor="pc-cat">Spent on</label>
              <Select id="pc-cat" className="input" value={form.category} onChange={(e) => set('category', e.target.value)} required>
                <option value="">Select…</option>
                {(data?.categories || []).map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <div>
              <label className="label" htmlFor="pc-amt">Amount</label>
              <input id="pc-amt" type="number" step="0.01" min="0.01" max={!isAccounts && data?.limit ? data.limit : undefined} className="input" value={form.amount} onChange={(e) => set('amount', e.target.value)} required />
              {!isAccounts && data?.limit ? <p className="mt-1 text-xs text-slate-400">{limitText}</p> : null}
            </div>
            <div>
              <label className="label" htmlFor="pc-date">Date</label>
              <input id="pc-date" type="date" className="input" max={localDate()} value={form.date} onChange={(e) => set('date', e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="pc-to">Paid to</label>
              <input id="pc-to" className="input" placeholder="e.g., Auto driver, hardware shop" value={form.paidTo} onChange={(e) => set('paidTo', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="pc-notes">Note</label>
              <input id="pc-notes" className="input" placeholder="e.g., Tea for 12 workers" value={form.notes} onChange={(e) => set('notes', e.target.value)} />
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!saved} onClose={() => setSaved(null)} title="Bill photo" footer={<button className="btn-primary" onClick={() => setSaved(null)}>Done</button>}>
        {saved && (
          <>
            <p className="mb-3 text-sm text-slate-500">{saved.category} · {formatMoney(saved.amount, currency)} · {formatDate(saved.date)}</p>
            <Attachments entityType="expense" entityId={saved.id} label="Bill / receipt" capture canUpload={canCheck || mine(saved)} />
          </>
        )}
      </Modal>
    </div>
  );
}
