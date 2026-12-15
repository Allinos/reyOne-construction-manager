import { useEffect, useState } from 'react';
import { listDirectory } from '../../lib/files';
import Modal from '../../components/Modal';
import Select from '../../components/Select';

const LABELS = [
  ['tasks', 'open task', 'open tasks'],
  ['stages', 'stage they lead', 'stages they lead'],
  ['projects', 'running project', 'running projects'],
  ['queries', 'open query', 'open queries'],
  ['issues', 'inspection issue to fix', 'inspection issues to fix'],
  ['inspections', 'inspection to carry out', 'inspections to carry out'],
];

// Shown when someone with open work is deactivated or deleted. Resolves with
// the colleague's id, null (leave the work where it is) or undefined (cancel).
export default function HandoverModal({ request, onDone }) {
  const [people, setPeople] = useState([]);
  const [to, setTo] = useState('');
  useEffect(() => {
    if (!request) return;
    setTo('');
    listDirectory().then((rows) => setPeople(rows.filter((p) => p.id !== request.user.id)));
  }, [request]);

  const open = request?.open || {};
  const finish = (value) => onDone(value);

  return (
    <Modal
      open={!!request}
      onClose={() => finish(undefined)}
      title={`Hand over ${request?.user.name || ''}'s work`}
      footer={(
        <>
          <button className="btn-secondary" onClick={() => finish(undefined)}>Cancel</button>
          <button className="btn-secondary" onClick={() => finish(null)}>Leave it unassigned</button>
          <button className="btn-primary" disabled={!to} onClick={() => finish(Number(to))}>Hand over and {request?.action || 'continue'}</button>
        </>
      )}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{request?.user.name} still has:</p>
      <ul className="my-3 space-y-1 text-sm">
        {LABELS.filter(([k]) => open[k]).map(([k, one, many]) => (
          <li key={k} className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-100 px-1.5 text-xs font-semibold text-brand-800">{open[k]}</span>
            {open[k] === 1 ? one : many}
          </li>
        ))}
      </ul>
      <label className="label" htmlFor="handover-to">Give this work to</label>
      <Select id="handover-to" className="input" value={to} onChange={(e) => setTo(e.target.value)}>
        <option value="">Choose a colleague…</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.designation ? ` · ${p.designation}` : ''}</option>)}
      </Select>
      <p className="mt-2 text-xs text-slate-400">They are told what was handed over. Finished work keeps {request?.user.name}'s name.</p>
    </Modal>
  );
}
