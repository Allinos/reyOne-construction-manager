import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { unwrap, errorMessage } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../../context/ConfirmContext';
import { useAuth } from '../../context/AuthContext';
import { Card, Spinner } from '../../components/ui';
import Icon from '../../components/Icon';
import { formatDateTime } from '../../lib/format';
import { Switch } from './editors';

const CALLBACK = '/api/v1/public/drive/callback';
const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// Settings → Backup: copy backups, photos and documents into the company's own Google Drive (free).
export default function GoogleDriveCard() {
  const toast = useToast();
  const confirm = useConfirm();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [st, setSt] = useState(null);
  const [cfg, setCfg] = useState({ clientId: '', clientSecret: '' });
  const [busy, setBusy] = useState('');
  const redirectUri = `${window.location.origin}${CALLBACK}`;
  const canEdit = can('settings.update');

  const load = () => unwrap(api.get('/settings/drive')).then((s) => { setSt(s); setCfg((c) => ({ ...c, clientId: s.clientId || '' })); }).catch(() => setSt(false));
  useEffect(() => { if (canEdit) load(); else setSt(false); }, [canEdit]);

  // Back from Google's sign-in page.
  useEffect(() => {
    const r = params.get('drive');
    if (!r) return;
    if (r === 'connected') toast.success('Google Drive connected');
    else toast.error(`Google Drive: ${params.get('message') || 'could not connect'}`);
    params.delete('drive'); params.delete('message');
    setParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (st === false) return null;
  if (!st) return <Card className="mt-4"><div className="flex justify-center p-6"><Spinner /></div></Card>;

  const put = async (patch, msg) => {
    try { setSt(await unwrap(api.put('/settings/drive/config', patch))); if (msg) toast.success(msg); } catch (e) { toast.error(errorMessage(e)); }
  };
  const saveKeys = async () => {
    if (!cfg.clientId.trim()) { toast.error('Enter the Client ID'); return; }
    if (!st.configured && !cfg.clientSecret.trim()) { toast.error('Enter the Client Secret'); return; }
    setBusy('keys');
    await put({ clientId: cfg.clientId.trim(), ...(cfg.clientSecret.trim() ? { clientSecret: cfg.clientSecret.trim() } : {}) }, 'Google keys saved');
    setCfg((c) => ({ ...c, clientSecret: '' }));
    setBusy('');
  };
  const connect = async () => {
    setBusy('connect');
    try {
      const { url } = await unwrap(api.post('/settings/drive/connect', { redirectUri }));
      window.location.href = url;
    } catch (e) { toast.error(errorMessage(e)); setBusy(''); }
  };
  const run = async () => {
    setBusy('run');
    try {
      const { result, status } = await unwrap(api.post('/settings/drive/run'));
      setSt(status);
      if (result.ok) toast.success(`Backed up (${size(result.backupBytes)}) · ${result.files} files · ${result.documents} documents`);
      else toast.error(result.error);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(''); }
  };
  const disconnect = async () => {
    if (!(await confirm({ title: 'Disconnect Google Drive?', message: 'Backups stop. Files already in your Drive stay there.', confirmLabel: 'Disconnect' }))) return;
    setBusy('disc');
    try { setSt(await unwrap(api.post('/settings/drive/disconnect'))); toast.success('Disconnected'); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(''); }
  };
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast.success('Copied'); } catch { /* ignore */ } };
  const last = st.lastRun;

  return (
    <Card className="mt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"><Icon name="cloud" className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
              Google Drive backup
              <span className={`badge ${st.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{st.connected ? 'Connected' : 'Not connected'}</span>
            </h3>
            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
              Free, in your own Google Drive: a nightly copy of all company data, plus every photo, bill and final document as normal files you can open. reyOne can only see the files it creates there.
            </p>
            {st.connected && <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{st.account || 'Google account'}{st.folderUrl && <> · <a className="font-medium text-brand-700 hover:underline" href={st.folderUrl} target="_blank" rel="noreferrer">Open folder</a></>}</p>}
          </div>
        </div>
        {st.connected && (
          <div className="flex gap-2">
            <button className="btn-ghost text-red-600" onClick={disconnect} disabled={!!busy}>Disconnect</button>
            <button className="btn-primary" onClick={run} disabled={!!busy || st.running}>{busy === 'run' || st.running ? <><Spinner className="h-4 w-4" /> Backing up…</> : <><Icon name="upload" className="h-4 w-4" /> Back up now</>}</button>
          </div>
        )}
      </div>

      {st.connected ? (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            {[
              ['Last backup', last ? formatDateTime(last.at) : 'Not yet', last && !last.ok],
              ['Result', last ? (last.ok ? `OK · ${size(last.backupBytes)}` : 'Failed') : '—', last && !last.ok],
              ['Files copied', st.syncedFiles],
              ['Waiting', st.pendingFiles],
            ].map(([k, v, bad]) => (
              <div key={k} className="rounded-xl bg-slate-50 px-2 py-2 dark:bg-slate-900/40"><p className={`text-sm font-semibold ${bad ? 'text-red-600' : 'text-slate-800 dark:text-slate-100'}`}>{v}</p><p className="text-[11px] text-slate-500">{k}</p></div>
            ))}
          </div>
          {last && !last.ok && <p className="text-sm text-red-600">{last.error}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div><p className="text-sm font-medium">Automatic nightly backup</p><p className="text-xs text-slate-500">Runs once a day after the chosen hour (server time)</p></div>
              <Switch checked={st.auto} onChange={(v) => put({ auto: v })} label="Automatic backup" />
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div className="flex-1"><p className="text-sm font-medium">Time and history</p><p className="text-xs text-slate-500">Older backups are deleted</p></div>
              <select className="input w-auto" value={st.hour} onChange={(e) => put({ hour: Number(e.target.value) })} aria-label="Backup hour">
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>)}
              </select>
              <select className="input w-auto" value={st.keep} onChange={(e) => put({ keep: Number(e.target.value) })} aria-label="Backups to keep">
                {[7, 14, 30, 60, 90].map((n) => <option key={n} value={n}>Keep {n}</option>)}
              </select>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div><p className="text-sm font-medium">Copy photos &amp; attachments</p><p className="text-xs text-slate-500">Site photos, bills, receipts, inspection evidence → Files/</p></div>
              <Switch checked={st.syncFiles} onChange={(v) => put({ syncFiles: v })} label="Copy files" />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div><p className="text-sm font-medium">Copy final documents</p><p className="text-xs text-slate-500">Quotations, invoices, work orders… → Documents/</p></div>
              <Switch checked={st.syncDocuments} onChange={(v) => put({ syncDocuments: v })} label="Copy documents" />
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-300">
            <li>Open <a className="font-medium text-brand-700 hover:underline" href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noreferrer">Google Cloud Console</a> with the Google account whose Drive you want to use, create a project (free) and <b>enable the Google Drive API</b>.</li>
            <li>Go to <b>APIs &amp; Services → OAuth consent screen</b>: choose “External”, fill the app name and your email, then press <b>Publish app</b> (otherwise Google disconnects it after 7 days). reyOne only asks for access to files it creates, so no Google review is needed.</li>
            <li>Go to <b>Credentials → Create credentials → OAuth client ID</b> → “Web application”. Under <b>Authorised redirect URIs</b> add:
              <span className="mt-1 flex items-center gap-1"><code className="break-all rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-700">{redirectUri}</code><button type="button" className="btn-ghost btn-sm" onClick={() => copy(redirectUri)} aria-label="Copy"><Icon name="copy" className="h-3.5 w-3.5" /></button></span>
            </li>
            <li>Paste the Client ID and Client Secret here, save, then press <b>Connect Google Drive</b>.</li>
          </ol>
          <div className="space-y-3">
            <div><label className="label">Client ID</label><input className="input" placeholder="…apps.googleusercontent.com" value={cfg.clientId} onChange={(e) => setCfg({ ...cfg, clientId: e.target.value })} /></div>
            <div><label className="label">Client Secret</label><input className="input" type="password" autoComplete="off" placeholder={st.configured ? 'Saved — leave empty to keep it' : 'GOCSPX-…'} value={cfg.clientSecret} onChange={(e) => setCfg({ ...cfg, clientSecret: e.target.value })} /></div>
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-secondary" onClick={saveKeys} disabled={!!busy}>{busy === 'keys' ? <Spinner className="h-4 w-4" /> : 'Save keys'}</button>
              <button className="btn-primary" onClick={connect} disabled={!st.configured || !!busy}>{busy === 'connect' ? <Spinner className="h-4 w-4" /> : 'Connect Google Drive'}</button>
            </div>
            <p className="text-[11px] text-slate-400">The secret is stored on your server only and is never shown again.</p>
          </div>
        </div>
      )}
    </Card>
  );
}
