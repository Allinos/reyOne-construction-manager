import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { unwrap, errorMessage } from '../../lib/api';
import { updateTask } from './api';
import { listDirectory } from '../../lib/files';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDate } from '../../lib/format';
import { PageHeader, Card, Spinner, EmptyState, Alert, Tabs } from '../../components/ui';
import Select from '../../components/Select';
import Icon from '../../components/Icon';

const getMyTasks = (params) => unwrap(api.get('/projects/my-tasks', { params }));

function dueInfo(deadline, done) {
  if (!deadline || done) return null;
  const days = Math.ceil((new Date(deadline).getTime() - Date.now()) / 86400000);
  if (days < 0) return { text: `${-days} day${days === -1 ? '' : 's'} late`, tone: 'bg-red-100 text-red-700' };
  if (days === 0) return { text: 'Due today', tone: 'bg-amber-100 text-amber-700' };
  if (days <= 7) return { text: `Due in ${days} day${days === 1 ? '' : 's'}`, tone: 'bg-amber-100 text-amber-700' };
  return null;
}

// Everything assigned to one person, across all projects, in one list.
export default function MyTasksPage() {
  const { user, can } = useAuth();
  const toast = useToast();
  const canPick = can('projects.update') && can('projects.view_all');
  const [who, setWho] = useState('');
  const [people, setPeople] = useState([]);
  const [view, setView] = useState('open');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    setError('');
    getMyTasks({ status: view, ...(who ? { userId: who } : {}) }).then(setData).catch((e) => setError(errorMessage(e)));
  }, [view, who]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (canPick) listDirectory().then(setPeople); }, [canPick]);

  const toggle = async (t) => {
    setBusy(t.id);
    try {
      await updateTask(t.projectId, t.phaseId, t.id, { status: t.status === 'completed' ? 'pending' : 'completed' });
      toast.success(t.status === 'completed' ? 'Task reopened' : 'Task done');
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const someoneElse = who && Number(who) !== user?.id;
  const name = someoneElse ? people.find((p) => p.id === Number(who))?.name || 'This person' : null;
  const tasks = data?.tasks || [];
  const stages = data?.stages || [];
  const openCount = tasks.filter((t) => t.status !== 'completed').length;
  const late = tasks.filter((t) => t.status !== 'completed' && t.deadline && new Date(t.deadline) < new Date(new Date().toDateString())).length;

  return (
    <div>
      <PageHeader
        title={someoneElse ? `${name}'s tasks` : 'My tasks'}
        subtitle={data ? `${openCount} open task${openCount === 1 ? '' : 's'}${late ? ` · ${late} late` : ''} across all projects` : 'Tasks assigned to you across all projects'}
        actions={canPick && (
          <Select className="input w-56" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Whose tasks">
            <option value="">My tasks</option>
            {people.filter((p) => p.id !== user?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
      />
      <Tabs
        tabs={[{ key: 'open', label: 'Open' }, { key: 'all', label: 'All, including done' }]}
        value={view}
        onChange={setView}
      />
      {error && <Alert>{error}</Alert>}
      {!data && !error ? (
        <div className="flex justify-center p-10"><Spinner /></div>
      ) : data && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="!p-0 overflow-hidden lg:col-span-2">
            <h3 className="border-b border-cream-200 px-4 py-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">Tasks</h3>
            {tasks.length === 0 ? (
              <div className="p-6"><EmptyState title={view === 'open' ? 'Nothing open' : 'No tasks yet'} hint={view === 'open' ? 'All assigned tasks are done.' : 'Tasks assigned on any project will show here.'} /></div>
            ) : (
              <ul className="divide-y divide-cream-200 dark:divide-slate-700">
                {tasks.map((t) => {
                  const done = t.status === 'completed';
                  const due = dueInfo(t.deadline, done);
                  return (
                    <li key={t.id} className="flex items-start gap-3 px-4 py-3">
                      <button
                        type="button"
                        disabled={busy === t.id || someoneElse}
                        onClick={() => toggle(t)}
                        title={someoneElse ? '' : done ? 'Reopen' : 'Mark done'}
                        aria-label={done ? `Reopen ${t.title}` : `Mark ${t.title} done`}
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 bg-white hover:border-brand-500 dark:border-slate-600 dark:bg-slate-800'} disabled:opacity-60`}
                      >
                        {busy === t.id ? <Spinner className="h-3 w-3" /> : done && <Icon name="check" className="h-3.5 w-3.5" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-medium ${done ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-slate-100'}`}>{t.title}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          <Link to={`/projects/${t.projectId}`} className="font-medium text-brand-700 hover:underline dark:text-brand-300">{t.projectName}</Link>
                          <span> · {t.phaseName}</span>
                        </p>
                        {t.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{t.description}</p>}
                      </div>
                      <div className="shrink-0 text-right">
                        {due && <span className={`badge ${due.tone}`}>{due.text}</span>}
                        {t.deadline && <p className="mt-1 text-xs text-slate-400">{formatDate(t.deadline)}</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card className="!p-0 overflow-hidden self-start">
            <h3 className="border-b border-cream-200 px-4 py-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">Stages {someoneElse ? 'they lead' : 'you lead'}</h3>
            {stages.length === 0 ? (
              <p className="px-4 py-5 text-sm text-slate-400">No stages assigned.</p>
            ) : (
              <ul className="divide-y divide-cream-200 dark:divide-slate-700">
                {stages.map((s) => {
                  const due = dueInfo(s.deadline, s.status === 'completed');
                  return (
                    <li key={s.id} className="px-4 py-3">
                      <Link to={`/projects/${s.projectId}`} className="text-sm font-medium text-slate-800 hover:underline dark:text-slate-100">{s.name}</Link>
                      <p className="text-xs text-slate-500">{s.projectName}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span>{s.tasksDone} of {s.tasksTotal} tasks done</span>
                        {due ? <span className={`badge ${due.tone}`}>{due.text}</span> : s.deadline && <span>{formatDate(s.deadline)}</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
