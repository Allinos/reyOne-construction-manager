import { useEffect, useState, useCallback } from 'react';
import { listUsers, createUser, updateUser, deleteUser, resetPassword, rolesForSelect } from './api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import { errorMessage } from '../../lib/api';
import { formatMoney, formatDateTime, formatDate } from '../../lib/format';
import { PageHeader, Card, Spinner, EmptyState, Pagination, Alert } from '../../components/ui';
import Modal from '../../components/Modal';
import Select from '../../components/Select';
import HandoverModal from './HandoverModal';

// Spacious user-detail view (rendered in a wide modal). Built as independent
// sections so more (Attendance, Payments…) can be added later.
function UserDetail({ user, currency }) {
  const Section = ({ title, children }) => (
    <div className="rounded-lg border border-cream-300 bg-cream-100 p-4 dark:border-slate-700">
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</h4>
      {children}
    </div>
  );
  const Row = ({ label, value }) => (
    <div className="flex justify-between py-1 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-700 dark:text-slate-200">{value ?? '—'}</span>
    </div>
  );
  const initials = (user.name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div>
      <div className="mb-5 flex items-center gap-4">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-100 text-xl font-semibold text-brand-700">
          {initials}
        </span>
        <div>
          <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">{user.name}</h3>
          <p className="text-sm text-slate-500">{user.email}</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="badge bg-brand-100 text-brand-700">{user.role?.name || '—'}</span>
            <span className={`badge ${user.status === 'ACTIVE' ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>{user.status}</span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Section title="Profile Information">
          <Row label="Phone" value={user.phone} />
          <Row label="Designation" value={user.designation} />
          <Row label="Type" value={STAFF_TYPES[user.staffType] || 'Employee'} />
          <Row label="Mobile app" value={user.mobileAccess === false ? 'No access' : 'Allowed'} />
          <Row label="Last sign-in" value={user.lastLoginAt ? formatDate(user.lastLoginAt) : 'Never'} />
          {user.staffType !== 'APP_USER' && <Row label="Monthly salary" value={user.salary != null ? formatMoney(user.salary, currency) : '—'} />}
          {user.joiningDate && <Row label="Joined" value={formatDate(user.joiningDate)} />}
          <Row label="Member since" value={formatDate(user.createdAt)} />
        </Section>
        <Section title="Last Login">
          <p className="text-sm text-slate-700 dark:text-slate-200">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never'}</p>
        </Section>
        <Section title="Attendance">
          <p className="text-sm text-slate-400">Attendance tracking coming soon.</p>
        </Section>
        <Section title="Payments">
          <p className="text-sm text-slate-400">Payroll & payments coming soon.</p>
        </Section>
      </div>
    </div>
  );
}

const STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];
const blank = { name: '', email: '', password: '', phone: '', designation: '', roleId: '', salary: '', status: 'ACTIVE', staffType: 'EMPLOYEE', joiningDate: '', mobileAccess: true };
export const STAFF_TYPES = { EMPLOYEE: 'Employee', APP_USER: 'App user only' };

export default function UsersPage() {
  const { bootstrap, can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const currency = bootstrap?.company?.currency || 'INR';
  const designations = bootstrap?.settings?.users?.designations || [];

  const [roles, setRoles] = useState([]);
  const [filters, setFilters] = useState({ search: '', roleId: '', status: '', page: 1 });
  const [result, setResult] = useState({ items: [], meta: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [pwModal, setPwModal] = useState(null); // { id, name, password }
  const [saving, setSaving] = useState(false);
  const [detailUser, setDetailUser] = useState(null);
  const [handover, setHandover] = useState(null); // { user, open, action, resolve }

  // Runs `fn`; if the person still has open work, asks who takes it over and
  // runs it again with that choice. Returns false if the user cancels.
  const withHandover = async (user, action, fn) => {
    try {
      await fn(undefined);
      return true;
    } catch (err) {
      const d = err?.response?.data?.error?.details;
      if (err?.response?.status !== 409 || d?.code !== 'HANDOVER') throw err;
      const choice = await new Promise((resolve) => setHandover({ user, open: d, action, resolve }));
      setHandover(null);
      if (choice === undefined) return false;
      await fn(choice);
      return true;
    }
  };

  const roleMap = Object.fromEntries(roles.map((r) => [r.id, r.name]));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v != null));
      setResult(await listUsers(clean));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  // Role list (for the filter and the user form) only for those allowed to read roles.
  useEffect(() => {
    if (can('roles.read') || can('users.create') || can('users.update')) rolesForSelect().then(setRoles);
  }, [can]);
  useEffect(() => {
    load();
  }, [load]);

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  const setField = (k, v) => setModal((m) => ({ ...m, form: { ...m.form, [k]: v } }));

  const openNew = () => setModal({ editingId: null, form: { ...blank } });
  const openEdit = (u) =>
    setModal({
      editingId: u.id,
      form: {
        name: u.name, email: u.email, phone: u.phone || '', designation: u.designation || '',
        roleId: u.roleId, salary: u.salary ?? '', status: u.status, password: '',
        staffType: u.staffType || 'EMPLOYEE', joiningDate: u.joiningDate ? String(u.joiningDate).slice(0, 10) : '', mobileAccess: u.mobileAccess !== false,
      },
    });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const f = modal.form;
      const body = {
        name: f.name, phone: f.phone || undefined, designation: f.designation || undefined,
        roleId: Number(f.roleId), status: f.status,
        staffType: f.staffType,
        joiningDate: f.joiningDate || null,
        mobileAccess: !!f.mobileAccess,
        salary: f.staffType !== 'EMPLOYEE' ? undefined : f.salary === '' ? (modal.editingId ? null : undefined) : Number(f.salary),
      };
      if (modal.editingId) {
        body.email = f.email;
        const done = await withHandover({ id: modal.editingId, name: f.name }, 'save', (handoverToId) => updateUser(modal.editingId, handoverToId === undefined ? body : { ...body, handoverToId }));
        if (!done) return;
        toast.success('User updated successfully');
      } else {
        await createUser({ ...body, email: f.email, password: f.password });
        toast.success('User created successfully');
      }
      setModal(null);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const doReset = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await resetPassword(pwModal.id, pwModal.password);
      setPwModal(null);
      toast.success('Password reset successfully');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (user) => {
    const okToDelete = await confirm({
      title: 'Delete user?',
      message: `This will remove ${user.name}.`,
      confirmLabel: 'Delete',
    });
    if (!okToDelete) return;
    try {
      if (!(await withHandover(user, 'delete', (to) => deleteUser(user.id, to)))) return;
      toast.success('User deleted');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="User Management"
        subtitle="Everyone who can sign in, and on-staff employees"
        actions={can('users.create') && <button className="btn-primary" onClick={openNew}>+ Add User</button>}
      />

      <Card className="mb-4">
        <div className="flex flex-wrap gap-3">
          <input className="input flex-1 min-w-[200px]" placeholder="Search name, email, phone…" value={filters.search} onChange={(e) => update({ search: e.target.value })} />
          <Select className="input w-auto" value={filters.roleId} onChange={(e) => update({ roleId: e.target.value })}>
            <option value="">All roles</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
          <Select className="input w-auto" value={filters.staffType || ''} onChange={(e) => update({ staffType: e.target.value })}>
            <option value="">All types</option>
            <option value="EMPLOYEE">Employees</option>
            <option value="APP_USER">App users only</option>
          </Select>
          <Select className="input w-auto" value={filters.status} onChange={(e) => update({ status: e.target.value })}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
      </Card>

      {error && <Alert>{error}</Alert>}

      <Card className="!p-0 overflow-hidden">
        {loading ? (
          <div className="flex justify-center p-10"><Spinner /></div>
        ) : result.items.length === 0 ? (
          <div className="p-6"><EmptyState title="No users found" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-left text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Designation</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {result.items.map((u) => (
                  <tr key={u.id} className="cursor-pointer hover:bg-cream-100" onClick={() => setDetailUser(u)}>
                    <td className="px-4 py-3 font-medium text-slate-800">{u.name}</td>
                    <td className="px-4 py-3 text-slate-600">{u.email}</td>
                    <td className="px-4 py-3 text-slate-600">{u.designation || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`badge ${u.staffType === 'APP_USER' ? 'bg-slate-100 text-slate-600' : 'bg-blue-50 text-blue-700'}`}>{STAFF_TYPES[u.staffType] || 'Employee'}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{roleMap[u.roleId] || u.role?.name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`badge ${u.status === 'ACTIVE' ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>
                        {u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      {can('users.update') && (
                        <>
                          <button className="pill-edit" onClick={() => openEdit(u)}>Edit</button>
                          <button className="pill ml-2 bg-cream-200 text-slate-600 hover:bg-cream-300" onClick={() => setPwModal({ id: u.id, name: u.name, password: '' })}>Reset PW</button>
                        </>
                      )}
                      {can('users.delete') && (
                        <button className="pill-delete ml-2" onClick={() => remove(u)}>Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Pagination meta={result.meta} onPage={(page) => update({ page })} />

      {/* Create / edit */}
      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.editingId ? 'Edit User' : 'Add User'}
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModal(null)}>Cancel</button>
            <button className="btn-primary" form="user-form" disabled={saving}>{saving ? <Spinner className="h-4 w-4" /> : 'Save'}</button>
          </>
        }
      >
        {modal && (
          <form id="user-form" onSubmit={save} className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="label">Name</label>
              <input className="input" placeholder="e.g., John Doe" value={modal.form.name} onChange={(e) => setField('name', e.target.value)} required />
            </div>
            <div>
              <label className="label">Email</label>
              <input type="email" className="input" placeholder="e.g., john@company.com" value={modal.form.email} onChange={(e) => setField('email', e.target.value)} required />
            </div>
            <div>
              <label className="label">Phone</label>
              <input className="input" placeholder="e.g., +91 98765 43210" value={modal.form.phone} onChange={(e) => setField('phone', e.target.value)} />
            </div>
            {!modal.editingId && (
              <div>
                <label className="label">Password</label>
                <input type="password" className="input" placeholder="At least 8 characters" value={modal.form.password} onChange={(e) => setField('password', e.target.value)} required minLength={8} />
              </div>
            )}
            <div>
              <label className="label">Designation</label>
              <input className="input" list="designations" placeholder="e.g., Site Engineer" value={modal.form.designation} onChange={(e) => setField('designation', e.target.value)} />
              <datalist id="designations">
                {designations.map((d) => <option key={d} value={d} />)}
              </datalist>
            </div>
            <div>
              <label className="label">Role</label>
              <Select className="input" value={modal.form.roleId} onChange={(e) => setField('roleId', e.target.value)} required>
                <option value="">Select…</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </div>
            <div className="col-span-2">
              <label className="label">User type</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { k: 'EMPLOYEE', t: 'Employee', d: 'On staff — included in Attendance & Payroll' },
                  { k: 'APP_USER', t: 'App user only', d: 'System access only (owner, partner, CA) — not on attendance/payroll' },
                ].map((o) => (
                  <button
                    type="button"
                    key={o.k}
                    onClick={() => setField('staffType', o.k)}
                    className={`rounded-lg border px-3 py-2 text-left ${modal.form.staffType === o.k ? 'border-brand-500 bg-brand-50 dark:bg-slate-700' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-600'}`}
                  >
                    <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">{o.t}</span>
                    <span className="block text-xs text-slate-500">{o.d}</span>
                  </button>
                ))}
              </div>
            </div>
            {modal.form.staffType === 'EMPLOYEE' && (
              <>
                <div>
                  <label className="label">Monthly salary</label>
                  <input type="number" step="0.01" min="0" className="input" placeholder="e.g., 35000" value={modal.form.salary} onChange={(e) => setField('salary', e.target.value)} />
                  <p className="mt-1 text-[11px] text-slate-400">Used by Salary &amp; Payroll. Daily-wage staff can be set up in Payroll.</p>
                </div>
                <div>
                  <label className="label">Joining date</label>
                  <input type="date" className="input" value={modal.form.joiningDate} onChange={(e) => setField('joiningDate', e.target.value)} />
                </div>
              </>
            )}
            <label className="col-span-2 flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-600">
              <span>
                <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">Mobile app access</span>
                <span className="block text-xs text-slate-500">Allow sign-in to the reyOne Site app (only when the Mobile App module is on). Turning it off signs them out of the app.</span>
              </span>
              <input type="checkbox" className="mt-1 h-4 w-4 accent-brand-600" checked={!!modal.form.mobileAccess} onChange={(e) => setField('mobileAccess', e.target.checked)} />
            </label>
            <div>
              <label className="label">Status</label>
              <Select className="input" value={modal.form.status} onChange={(e) => setField('status', e.target.value)}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
          </form>
        )}
      </Modal>

      {/* Reset password */}
      <Modal
        open={Boolean(pwModal)}
        onClose={() => setPwModal(null)}
        title={`Reset password — ${pwModal?.name || ''}`}
        footer={
          <>
            <button className="btn-secondary" onClick={() => setPwModal(null)}>Cancel</button>
            <button className="btn-primary" form="pw-form" disabled={saving}>{saving ? <Spinner className="h-4 w-4" /> : 'Reset'}</button>
          </>
        }
      >
        {pwModal && (
          <form id="pw-form" onSubmit={doReset}>
            <label className="label">New password</label>
            <input type="password" className="input" value={pwModal.password} onChange={(e) => setPwModal((m) => ({ ...m, password: e.target.value }))} required minLength={8} />
            <p className="mt-2 text-xs text-slate-400">The user's other sessions will be signed out.</p>
          </form>
        )}
      </Modal>

      {/* User detail */}
      <Modal
        open={Boolean(detailUser)}
        onClose={() => setDetailUser(null)}
        title="User Details"
        wide
        footer={
          <>
            <button className="btn-secondary" onClick={() => setDetailUser(null)}>Close</button>
            {can('users.update') && detailUser && (
              <button className="btn-primary" onClick={() => { openEdit(detailUser); setDetailUser(null); }}>Edit</button>
            )}
          </>
        }
      >
        {detailUser && <UserDetail user={detailUser} currency={currency} />}
      </Modal>

      <HandoverModal request={handover} onDone={(v) => handover?.resolve(v)} />
    </div>
  );
}
