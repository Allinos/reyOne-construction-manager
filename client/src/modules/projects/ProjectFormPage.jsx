import { useEffect, useState } from 'react';
import api from '../../lib/api';
import { useParams, useNavigate } from 'react-router-dom';
import { getProject, createProject, updateProject, getFieldDefs, listClients, lastReference } from './api';
import FieldConfigModal from './FieldConfigModal';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { errorMessage } from '../../lib/api';
import { toAmount, amountPreview } from '../../lib/format';
import { PageHeader, Card, Spinner, Alert, PageLoader } from '../../components/ui';
import Icon from '../../components/Icon';
import SearchSelect from '../../components/SearchSelect';
import Select from '../../components/Select';

function Field({ label, required, children }) {
  return (
    <div>
      <label className="label">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
    </div>
  );
}

const emptyForm = {
  referenceNumber: '',
  name: '',
  clientName: '',
  clientPhone: '',
  clientEmail: '',
  clientAddress: '',
  category: '',
  status: 'pending',
  agreementDate: '',
  startDate: '',
  endDate: '',
  projectAmount: '',
  advanceAmount: '',
  siteLat: '',
  siteLng: '',
  siteRadius: '',
};

// "12.97, 77.59", a Google Maps link (…/@12.97,77.59,17z or ?q=12.97,77.59) → [lat, lng].
function parseLocation(text) {
  const m = /(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.exec(text || '');
  if (!m) return null;
  const lat = Number(m[1]); const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

function SiteLocation({ form, set }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const here = () => {
    if (!navigator.geolocation) { setMsg('This browser cannot read your location.'); return; }
    setBusy(true); setMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => { set('siteLat', pos.coords.latitude.toFixed(6)); set('siteLng', pos.coords.longitude.toFixed(6)); setMsg(`Located within ${Math.round(pos.coords.accuracy)} m`); setBusy(false); },
      (err) => { setMsg(err.message || 'Location permission denied'); setBusy(false); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  const paste = (e) => {
    const loc = parseLocation(e.target.value);
    if (loc) { set('siteLat', String(loc[0])); set('siteLng', String(loc[1])); setMsg('Location taken from the link'); e.target.value = ''; }
  };
  const has = form.siteLat !== '' && form.siteLng !== '';
  return (
    <div className="mt-4 border-t border-cream-200 pt-4 dark:border-slate-700">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Site location</p>
          <p className="text-xs text-slate-500">Used to check that mobile check-ins happen at the site (GPS attendance).</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={here} disabled={busy}>{busy ? 'Locating…' : 'Use my current location'}</button>
          {has && <a className="btn-ghost btn-sm" href={`https://www.google.com/maps?q=${form.siteLat},${form.siteLng}`} target="_blank" rel="noreferrer">Open in Maps</a>}
          {has && <button type="button" className="btn-ghost btn-sm text-red-600" onClick={() => { set('siteLat', ''); set('siteLng', ''); setMsg(''); }}>Clear</button>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <Field label="Paste a Google Maps link"><input className="input" placeholder="https://maps.google.com/…" onChange={paste} /></Field>
        <Field label="Latitude"><input className="input" inputMode="decimal" placeholder="e.g., 25.6093" value={form.siteLat} onChange={(e) => set('siteLat', e.target.value)} /></Field>
        <Field label="Longitude"><input className="input" inputMode="decimal" placeholder="e.g., 85.1376" value={form.siteLng} onChange={(e) => set('siteLng', e.target.value)} /></Field>
        <Field label="Radius (metres)"><input type="number" min="20" max="20000" className="input" placeholder="Company default" value={form.siteRadius} onChange={(e) => set('siteRadius', e.target.value)} /></Field>
      </div>
      {msg && <p className="mt-1 text-xs text-slate-500">{msg}</p>}
    </div>
  );
}

export default function ProjectFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { bootstrap } = useAuth();
  const toast = useToast();
  const settings = bootstrap?.settings?.projects || {};
  const categories = settings.categories || [];
  const statuses = settings.statuses || [];
  const phaseTemplates = settings.phase_templates || [];

  const [form, setForm] = useState(emptyForm);
  const [customFields, setCustomFields] = useState({});
  const [defs, setDefs] = useState([]);
  const [clients, setClients] = useState([]);
  const [clientMode, setClientMode] = useState('new'); // 'new' | 'existing'
  const [lastRef, setLastRef] = useState(null);
  const [selectedStages, setSelectedStages] = useState([]);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showConfig, setShowConfig] = useState(false);

  const loadDefs = () => getFieldDefs().then((d) => setDefs(d.filter((x) => x.visible))).catch(() => {});

  useEffect(() => {
    loadDefs();
    if (isEdit) {
      getProject(id)
        .then((p) => {
          setForm({
            referenceNumber: p.referenceNumber || '',
            name: p.name || '',
            clientName: p.clientName || '',
            clientPhone: p.clientPhone || '',
            clientEmail: p.clientEmail || '',
            clientAddress: p.clientAddress || '',
            category: p.category || '',
            status: p.status || 'pending',
            agreementDate: p.agreementDate ? p.agreementDate.slice(0, 10) : '',
            startDate: p.startDate ? p.startDate.slice(0, 10) : '',
            endDate: p.endDate ? p.endDate.slice(0, 10) : '',
            projectAmount: p.projectAmount ?? '',
            advanceAmount: p.advanceAmount ?? '',
            siteLat: p.siteLat ?? '',
            siteLng: p.siteLng ?? '',
            siteRadius: p.siteRadius ?? '',
          });
          setCustomFields(p.customFields || {});
        })
        .catch((err) => setError(errorMessage(err)))
        .finally(() => setLoading(false));
    } else {
      // Create mode: load existing clients and the last generated reference.
      listClients().then(setClients).catch(() => {});
      // Opened from a client's profile: start with that client chosen.
      const presetClient = new URLSearchParams(window.location.search).get('clientId');
      if (presetClient) {
        api.get(`/clients/${presetClient}`).then((r) => {
          const c = r.data.data;
          if (!c) return;
          setClientMode('existing');
          setForm((f) => ({ ...f, clientName: c.name || '', clientPhone: c.phone || '', clientEmail: c.email || '', clientAddress: c.address || '' }));
        }).catch(() => {});
      }
      lastReference().then(setLastRef).catch(() => {});
      setSelectedStages([...phaseTemplates]); // all predefined stages selected by default
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setCustom = (k, v) => setCustomFields((c) => ({ ...c, [k]: v }));

  // Prefill client fields when an existing client is chosen.
  const pickClient = (name) => {
    const c = clients.find((x) => x.name === name);
    if (!c) return;
    setForm((f) => ({
      ...f,
      clientName: c.name || '',
      clientPhone: c.phone || '',
      clientEmail: c.email || '',
      clientAddress: c.address || '',
    }));
  };

  const switchClientMode = (mode) => {
    setClientMode(mode);
    if (mode === 'new') {
      setForm((f) => ({ ...f, clientName: '', clientPhone: '', clientEmail: '', clientAddress: '' }));
    }
  };

  const toggleStage = (name) =>
    setSelectedStages((s) => (s.includes(name) ? s.filter((x) => x !== name) : [...s, name]));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const body = {
        ...form,
        projectAmount: form.projectAmount === '' ? 0 : toAmount(form.projectAmount),
        advanceAmount: form.advanceAmount === '' ? 0 : toAmount(form.advanceAmount),
        customFields,
        siteLat: form.siteLat === '' ? null : Number(form.siteLat),
        siteLng: form.siteLng === '' ? null : Number(form.siteLng),
        siteRadius: form.siteRadius === '' ? null : Number(form.siteRadius),
      };
      if (!isEdit && body.siteLat == null) { delete body.siteLat; delete body.siteLng; delete body.siteRadius; }
      if (!body.referenceNumber) delete body.referenceNumber;
      if (!body.agreementDate) delete body.agreementDate;
      if (!body.startDate) delete body.startDate;
      if (!body.endDate) delete body.endDate;

      if (isEdit) {
        await updateProject(id, body);
        toast.success('Project updated successfully');
        navigate(`/projects/${id}`);
      } else {
        // Build the selected stages. Tasks are added later inside the project.
        // If no stage is selected, the backend falls back to the template.
        body.phases = selectedStages.map((name, i) => ({ name, sortOrder: i }));
        const created = await createProject(body);
        toast.success('Project created successfully');
        navigate(`/projects/${created.id}`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader />;

  return (
    <div>
      <PageHeader
        title={isEdit ? 'Edit Project' : 'Add Project'}
        actions={
          <button type="button" className="btn-secondary" onClick={() => setShowConfig(true)} title="Configure form fields">
            <Icon name="settings" className="h-4 w-4" /> Configure
          </button>
        }
      />

      {error && <Alert>{error}</Alert>}

      <form onSubmit={onSubmit} className="space-y-6">
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-700">Client Details</h2>
            {!isEdit && (
              <div className="segmented">
                <button
                  type="button"
                  className={`seg ${clientMode === 'new' ? 'seg-on' : ''}`}
                  onClick={() => switchClientMode('new')}
                >
                  New Client
                </button>
                <button
                  type="button"
                  className={`seg ${clientMode === 'existing' ? 'seg-on' : ''}`}
                  onClick={() => switchClientMode('existing')}
                >
                  Existing Client
                </button>
              </div>
            )}
          </div>

          {!isEdit && clientMode === 'existing' && (
            <div className="mb-4 md:w-1/2">
              <label className="label">Select Client</label>
              <SearchSelect
                options={clients}
                value={form.clientName}
                onChange={pickClient}
                getKey={(c) => c.name}
                getLabel={(c) => c.name}
                getSub={(c) => c.phone || ''}
                getSearch={(c) => `${c.name} ${c.phone || ''}`}
                placeholder="Search client by name or phone…"
                recentHint="Showing recent clients — type to search"
              />
              <p className="mt-1 text-xs text-slate-400">Their stored details fill in below — complete the project details and create.</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Client Name" required>
              <input className="input" placeholder="e.g., Mintu Sharma" value={form.clientName} onChange={(e) => set('clientName', e.target.value)} required />
            </Field>
            <Field label="Phone">
              <input className="input" placeholder="e.g., +91 98765 43210" value={form.clientPhone} onChange={(e) => set('clientPhone', e.target.value)} />
            </Field>
            <Field label="Email">
              <input type="email" className="input" placeholder="e.g., client@example.com" value={form.clientEmail} onChange={(e) => set('clientEmail', e.target.value)} />
            </Field>
            <Field label="Address">
              <input className="input" placeholder="e.g., 123 MG Road, Siwan" value={form.clientAddress} onChange={(e) => set('clientAddress', e.target.value)} />
            </Field>
          </div>
        </Card>

        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-700">Project Details</h2>
            {!isEdit && (
              <span className="text-xs text-slate-500">
                Last Reference Number:{' '}
                <span className="font-semibold text-brand-600">{lastRef?.last || '—'}</span>
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Reference Number">
              <input className="input" placeholder="Auto-generated if blank" value={form.referenceNumber} onChange={(e) => set('referenceNumber', e.target.value)} />
            </Field>
            <Field label="Project Name" required>
              <input className="input" placeholder="e.g., 3BHK Villa Construction" value={form.name} onChange={(e) => set('name', e.target.value)} required />
            </Field>
            <Field label="Category">
              <Select className="input" value={form.category} onChange={(e) => set('category', e.target.value)}>
                <option value="">Select…</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select className="input" value={form.status} onChange={(e) => set('status', e.target.value)}>
                {statuses.map((s) => (
                  <option key={s.key} value={s.key}>{s.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Agreement / Working Date">
              <input type="date" className="input" value={form.agreementDate} onChange={(e) => set('agreementDate', e.target.value)} />
            </Field>
            <Field label="Start Date">
              <input type="date" className="input" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
            </Field>
            <Field label="Target Completion">
              <input type="date" className="input" value={form.endDate} onChange={(e) => set('endDate', e.target.value)} />
            </Field>
            <Field label="Project Amount">
              <input type="number" step="0.01" min="0" className="input" placeholder="e.g., 1500000" value={form.projectAmount} onChange={(e) => set('projectAmount', e.target.value)} />
              {amountPreview(form.projectAmount) && <p className="mt-1 text-xs font-medium text-brand-600">{amountPreview(form.projectAmount)}</p>}
            </Field>
            <Field label="Advance Amount">
              <input type="number" step="0.01" min="0" className="input" placeholder="e.g., 100000" value={form.advanceAmount} onChange={(e) => set('advanceAmount', e.target.value)} />
              {amountPreview(form.advanceAmount) && <p className="mt-1 text-xs font-medium text-brand-600">{amountPreview(form.advanceAmount)}</p>}
              {!isEdit && <p className="mt-1 text-[11px] text-slate-400">Already received? It is recorded as a payment on the agreement date — don&apos;t enter it again in Finance.</p>}
            </Field>
          </div>

          <SiteLocation form={form} set={set} />

          {defs.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-cream-200 pt-4 md:grid-cols-2">
              {defs.map((d) => (
                <Field key={d.key} label={d.label} required={d.required}>
                  {d.fieldType === 'textarea' ? (
                    <textarea className="input" value={customFields[d.key] || ''} onChange={(e) => setCustom(d.key, e.target.value)} required={d.required} />
                  ) : d.fieldType === 'select' ? (
                    <Select className="input" value={customFields[d.key] || ''} onChange={(e) => setCustom(d.key, e.target.value)} required={d.required}>
                      <option value="">Select…</option>
                      {(d.options || []).map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </Select>
                  ) : d.fieldType === 'checkbox' ? (
                    <input type="checkbox" checked={Boolean(customFields[d.key])} onChange={(e) => setCustom(d.key, e.target.checked)} />
                  ) : (
                    <input type={d.fieldType === 'number' ? 'number' : d.fieldType === 'date' ? 'date' : 'text'} className="input" value={customFields[d.key] || ''} onChange={(e) => setCustom(d.key, e.target.value)} required={d.required} />
                  )}
                </Field>
              ))}
            </div>
          )}
        </Card>

        {!isEdit && (
          <Card>
            <h2 className="mb-4 font-semibold text-slate-700 dark:text-slate-200">Project Stages</h2>
            <p className="mb-3 text-xs text-slate-400">Select one or more predefined stages for this project.</p>
            <div className="flex flex-wrap gap-2">
              {phaseTemplates.map((name) => {
                const on = selectedStages.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => toggleStage(name)}
                    className={`rounded-lg border px-3 py-1.5 text-sm ${
                      on ? 'border-brand-400 bg-brand-50 text-brand-700 dark:bg-slate-700' : 'border-cream-300 text-slate-600 dark:border-slate-600'
                    }`}
                  >
                    {on ? '✓ ' : ''}{name}
                  </button>
                );
              })}
              {phaseTemplates.length === 0 && <span className="text-sm text-slate-400">No stages configured in Settings.</span>}
            </div>
            <p className="mt-3 text-xs text-slate-400">Tasks are added later, inside each stage after the project is created.</p>
          </Card>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => navigate('/projects')}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? <Spinner className="h-4 w-4" /> : isEdit ? 'Save Changes' : 'Create Project'}
          </button>
        </div>
      </form>

      <FieldConfigModal open={showConfig} onClose={() => setShowConfig(false)} onChanged={loadDefs} />
    </div>
  );
}
