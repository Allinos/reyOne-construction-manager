import { useMemo, useState } from 'react';
import { Card, Spinner, Alert } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/api';
import { formatDate, localDate } from '../../lib/format';
import { updateSetting } from './api';
import { Switch } from './editors';

// Every date from `from` to `to` inclusive (YYYY-MM-DD), max 60 days.
function datesBetween(from, to) {
  const out = [];
  const d = new Date(`${from}T12:00:00`);
  const end = new Date(`${(to || from)}T12:00:00`);
  while (d <= end && out.length < 60) {
    out.push(localDate(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// Group consecutive dates with the same name into one closure for display.
function groupClosures(list) {
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
  const groups = [];
  for (const h of sorted) {
    const last = groups[groups.length - 1];
    const next = last && localDate(new Date(new Date(`${last.to}T12:00:00`).getTime() + 86400000));
    if (last && last.name === h.name && last.paid === !!h.paid && next === h.date) last.to = h.date;
    else groups.push({ from: h.date, to: h.date, name: h.name, paid: !!h.paid });
  }
  return groups;
}

// Holidays and business closures (Diwali, monsoon shutdown, owner's leave…).
// On these days the attendance sheet shows "closed" and nobody is counted absent.
export default function HolidaysCard({ initial }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { reloadBootstrap } = useAuth();
  const [list, setList] = useState(Array.isArray(initial) ? initial : []);
  const [form, setForm] = useState({ from: localDate(), to: '', name: '', paid: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPast, setShowPast] = useState(false);
  const today = localDate();
  const groups = useMemo(() => groupClosures(list), [list]);
  const shown = groups.filter((g) => showPast || g.to >= today);

  const persist = async (next, msg) => {
    setBusy(true);
    setError('');
    try {
      await updateSetting('attendance', 'holidays', next);
      setList(next);
      reloadBootstrap?.();
      toast.success(msg);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setError('Give the closure a name, e.g. Diwali or Site shutdown.'); return; }
    if (form.to && form.to < form.from) { setError('The end date is before the start date.'); return; }
    const dates = datesBetween(form.from, form.to);
    const keep = list.filter((h) => !dates.includes(h.date));
    const next = [...keep, ...dates.map((date) => ({ date, name: form.name.trim(), paid: form.paid }))];
    if (await persist(next, dates.length > 1 ? `Closed for ${dates.length} days` : 'Holiday added')) {
      setForm({ from: localDate(), to: '', name: '', paid: false });
    }
  };

  const remove = async (g) => {
    const dates = datesBetween(g.from, g.to);
    if (!(await confirm({ title: 'Remove this closure?', message: `${g.name} · ${dates.length} day${dates.length > 1 ? 's' : ''}`, confirmLabel: 'Remove' }))) return;
    persist(list.filter((h) => !(dates.includes(h.date) && h.name === g.name)), 'Closure removed');
  };

  return (
    <Card className="max-w-3xl">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-800 dark:text-slate-100">Holidays & closures</h3>
          <p className="text-xs text-slate-500">Days the business is closed. The attendance sheet shows them as closed, nobody is counted absent and working-day counts skip them.</p>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-500"><input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Show past</label>
      </div>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}

      <form onSubmit={add} className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr] lg:items-end dark:border-slate-700 dark:bg-slate-900/40">
        <div>
          <label className="label" htmlFor="hol-from">From</label>
          <input id="hol-from" type="date" className="input" value={form.from} onChange={(e) => setForm((f) => ({ ...f, from: e.target.value }))} required />
        </div>
        <div>
          <label className="label" htmlFor="hol-to">To (optional)</label>
          <input id="hol-to" type="date" className="input" min={form.from} value={form.to} onChange={(e) => setForm((f) => ({ ...f, to: e.target.value }))} />
        </div>
        <div>
          <label className="label" htmlFor="hol-name">Name</label>
          <input id="hol-name" className="input" placeholder="e.g., Diwali, Monsoon shutdown" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </div>
        <div className="flex h-[38px] items-center gap-2">
          <Switch checked={form.paid} onChange={(v) => setForm((f) => ({ ...f, paid: v }))} label="Paid for daily-wage labour" />
          <span className="text-xs text-slate-600 dark:text-slate-300">Paid for daily wage</span>
        </div>
        <button className="btn-primary" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : 'Add'}</button>
      </form>

      {shown.length === 0 ? (
        <p className="py-4 text-center text-sm text-slate-400">No {showPast ? '' : 'upcoming '}holidays or closures.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-700">
          {shown.map((g) => {
            const days = datesBetween(g.from, g.to).length;
            return (
              <li key={`${g.from}-${g.name}`} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{g.name}</p>
                  <p className="text-xs text-slate-500">
                    {formatDate(g.from)}{g.to !== g.from ? ` – ${formatDate(g.to)}` : ''} · {days} day{days > 1 ? 's' : ''}
                    {g.paid ? ' · paid for daily wage' : ''}
                  </p>
                </div>
                <button type="button" className="pill-delete" onClick={() => remove(g)} disabled={busy}>Remove</button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-slate-400">Monthly-salary staff are paid as usual. Daily-wage labour is paid for a closed day only when “Paid for daily wage” is on. Anyone who does work that day can still be marked present.</p>
    </Card>
  );
}
