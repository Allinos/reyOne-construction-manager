import { useEffect, useState } from 'react';
import Modal from '../../components/Modal';
import Icon from '../../components/Icon';
import { Spinner } from '../../components/ui';
import api, { unwrap, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { waUrl } from '../../lib/share';

// Share a saved document as a read-only link — on WhatsApp (free wa.me link)
// or anywhere else. The recipient opens it in the browser and can print / save as PDF.
export default function ShareModal({ doc, onClose }) {
  const { bootstrap, can } = useAuth();
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const company = bootstrap?.company?.name || '';

  useEffect(() => {
    unwrap(api.post(`/documents/${doc.id}/share`))
      .then((r) => {
        const url = `${window.location.origin}${r.path}`;
        setInfo({ ...r, url });
        setPhone(r.recipient?.phone || '');
        setText(`${r.recipient?.name ? `Dear ${r.recipient.name},\n` : ''}Please find the ${doc.title}${doc.reference ? ` (${doc.reference})` : ''} from ${company}:\n${url}`);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [doc, company]);

  const copy = async (value, what) => {
    try { await navigator.clipboard.writeText(value); toast.success(`${what} copied`); } catch { toast.error('Could not copy'); }
  };
  const stop = async () => {
    try { await unwrap(api.delete(`/documents/${doc.id}/share`)); toast.success('Link turned off — it no longer opens'); onClose(); } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <Modal open onClose={onClose} title={`Share · ${doc.title}`}
      footer={info && (
        <>
          {(can('documents.update') || can('documents.create')) && <button className="btn-ghost mr-auto text-red-600" onClick={stop}>Turn off link</button>}
          <button className="btn-secondary" onClick={() => copy(text, 'Message')}><Icon name="copy" className="h-4 w-4" /> Copy message</button>
          <a className="btn-primary" href={waUrl(phone, text)} target="_blank" rel="noreferrer"><Icon name="whatsapp" className="h-4 w-4" /> Open WhatsApp</a>
        </>
      )}>
      {error ? <p className="text-sm text-red-600">{error}</p> : !info ? <div className="flex justify-center p-8"><Spinner /></div> : (
        <div className="space-y-3">
          <div>
            <label className="label">Link (anyone with it can view and print)</label>
            <div className="flex gap-2">
              <input readOnly className="input font-mono text-xs" value={info.url} onFocus={(e) => e.target.select()} />
              <button className="btn-secondary" onClick={() => copy(info.url, 'Link')}><Icon name="copy" className="h-4 w-4" /></button>
              <a className="btn-secondary" href={info.url} target="_blank" rel="noreferrer" title="Open"><Icon name="eye" className="h-4 w-4" /></a>
            </div>
          </div>
          <div>
            <label className="label">WhatsApp number {info.recipient?.name && <span className="font-normal text-slate-400">· {info.recipient.name}</span>}</label>
            <input className="input" inputMode="tel" placeholder="e.g., 98765 43210 — leave empty to choose the chat in WhatsApp" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <label className="label">Message</label>
            <textarea className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>
      )}
    </Modal>
  );
}
