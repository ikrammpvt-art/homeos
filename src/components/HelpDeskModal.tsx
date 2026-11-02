import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleAlert, LifeBuoy, Plus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useClinic } from '../context/ClinicContext';
import { useHelpDesk } from '../context/HelpDeskContext';
import { MessageScreenshots, ScreenshotPicker, addShots, pastedImages, releaseShots, type PendingShot } from './HelpDeskScreenshots';
import {
  attachScreenshots, buildTicketContext, createTicket, getTicket, listMyTickets, markTicketSolved, replyToTicket,
  type TicketSummary, type TicketThread,
} from '../services/helpdeskService';
import {
  BODY_MAX, PRIVACY_WARNING, STATUS_LABEL, SUBJECT_MAX, TICKET_CATEGORIES,
  formatTicketNo, formatWhen, helpdeskErrorMessage, validateDraft, type TicketCategory,
} from '../utils/helpdesk';

type View = { kind: 'list' } | { kind: 'new' } | { kind: 'thread'; id: string; notice?: string };

/** Text typed but not sent yet. Kept in the window, so Back or Escape never throws a message away. */
interface NewDraft { category: TicketCategory; subject: string; body: string; shots: PendingShot[] }
const emptyDraft: NewDraft = { category: 'problem', subject: '', body: '', shots: [] };

const REFRESH_MS = 30_000;
const field =
  'w-full px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';
const primaryButton =
  'min-h-11 px-4 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
const quietButton =
  'min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 cursor-pointer';

const statusStyle: Record<string, string> = {
  open: 'bg-teal-50 text-teal-900 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/60',
  waiting_on_clinic: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
  solved: 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
  closed: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

const StatusChip: React.FC<{ status: string }> = ({ status }) => (
  <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusStyle[status] || statusStyle.closed}`}>
    {STATUS_LABEL[status as keyof typeof STATUS_LABEL] || status}
  </span>
);

const ErrorLine: React.FC<{ text: string }> = ({ text }) =>
  text ? (
    <p role="alert" className="flex items-start gap-1.5 text-sm font-semibold text-rose-700 dark:text-rose-400">
      <CircleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </p>
  ) : null;

/** The window clinics use to write to HomeOS support and read the answers. */
export const HelpDeskModal: React.FC = () => {
  const { close } = useHelpDesk();
  const [view, setView] = useState<View>({ kind: 'list' });
  const [newDraft, setNewDraft] = useState<NewDraft>(emptyDraft);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const back = useCallback(() => {
    setView(v => (v.kind === 'list' ? v : { kind: 'list' }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (view.kind === 'list') close();
      else back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view.kind, close, back]);

  const title = view.kind === 'new' ? 'New ticket' : view.kind === 'thread' ? 'Ticket' : 'Help desk';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60" role="dialog" aria-modal="true" aria-labelledby="helpdesk-title">
      <div className="w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[85dvh] flex flex-col bg-white dark:bg-slate-900 rounded-t-xl sm:rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          {view.kind !== 'list' ? (
            <button type="button" onClick={back} className="min-h-11 min-w-11 -ml-2 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 cursor-pointer" aria-label="Back to your tickets">
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <LifeBuoy className="w-5 h-5 text-teal-800 dark:text-teal-400 shrink-0" aria-hidden="true" />
          )}
          <h2 id="helpdesk-title" className="flex-1 text-lg font-bold tracking-tight text-slate-900 dark:text-white">{title}</h2>
          <button type="button" onClick={close} className="min-h-11 min-w-11 -mr-2 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 cursor-pointer" aria-label="Close help desk">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {view.kind === 'list' && <TicketList onNew={() => setView({ kind: 'new' })} onOpen={id => setView({ kind: 'thread', id })} />}
          {view.kind === 'new' && (
            <NewTicket
              draft={newDraft}
              setDraft={setNewDraft}
              onCreated={(t, notice) => { releaseShots(newDraft.shots); setNewDraft(emptyDraft); setView({ kind: 'thread', id: t.id, notice }); }}
            />
          )}
          {view.kind === 'thread' && (
            <Thread
              id={view.id}
              notice={view.notice}
              reply={replyDrafts[view.id] || ''}
              setReply={text => setReplyDrafts(prev => ({ ...prev, [view.id]: text }))}
            />
          )}
        </div>
      </div>
    </div>
  );
};

const TicketList: React.FC<{ onNew: () => void; onOpen: (id: string) => void }> = ({ onNew, onOpen }) => {
  const { user } = useAuth();
  const clinicId = user?.clinicId || '';
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    listMyTickets(clinicId)
      .then(rows => { setTickets(rows); setError(''); })
      .catch(err => setError(helpdeskErrorMessage(err)));
  }, [clinicId]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-400">Write to HomeOS support and read the answers here.</p>
        <button type="button" onClick={onNew} className={`${primaryButton} inline-flex items-center gap-1.5 shrink-0`}>
          <Plus className="w-4 h-4" aria-hidden="true" /> New ticket
        </button>
      </div>
      <ErrorLine text={error} />
      {tickets === null && !error && <p role="status" className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">Loading your tickets</p>}
      {tickets !== null && tickets.length === 0 && (
        <div className="py-10 text-center space-y-1">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">No tickets yet</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">When something is not working, or you are stuck, write a ticket and we will reply here.</p>
        </div>
      )}
      {tickets !== null && tickets.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {tickets.map(t => (
            <li key={t.id}>
              <button type="button" onClick={() => onOpen(t.id)} className="w-full text-left px-3 py-3 min-h-14 flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700 cursor-pointer">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{formatTicketNo(t.ticketNo)}</span>
                    <StatusChip status={t.status} />
                    {t.unread && <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-teal-800 text-white text-[10px] font-bold">New reply</span>}
                  </div>
                  <div className={`mt-0.5 text-sm truncate ${t.unread ? 'font-bold text-slate-900 dark:text-white' : 'font-semibold text-slate-800 dark:text-slate-200'}`}>{t.subject}</div>
                  {!t.mine && <div className="text-[11px] text-slate-500 dark:text-slate-400">Opened by someone else in your clinic</div>}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 pt-0.5">{formatWhen(t.lastMessageAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const NewTicket: React.FC<{ draft: NewDraft; setDraft: React.Dispatch<React.SetStateAction<NewDraft>>; onCreated: (t: TicketSummary, notice?: string) => void }> = ({ draft, setDraft, onCreated }) => {
  const { user } = useAuth();
  const { activeTab } = useClinic();
  const { refreshUnread } = useHelpDesk();
  const { category, subject, body } = draft;
  const setCategory = (value: TicketCategory) => setDraft(d => ({ ...d, category: value }));
  const setSubject = (value: string) => setDraft(d => ({ ...d, subject: value }));
  const setBody = (value: string) => setDraft(d => ({ ...d, body: value }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shotProblem, setShotProblem] = useState('');
  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    const { shots, problem } = await addShots(files, draft.shots);
    setDraft(d => ({ ...d, shots }));
    setShotProblem(problem);
  };
  const removeShot = (id: string) => setDraft(d => {
    releaseShots(d.shots.filter(s => s.id === id));
    return { ...d, shots: d.shots.filter(s => s.id !== id) };
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problem = validateDraft(subject, body);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError('');
    try {
      const ticket = await createTicket(user?.clinicId || '', {
        subject: subject.trim(), category, body: body.trim(), context: buildTicketContext(activeTab),
      });
      refreshUnread();
      let notice: string | undefined;
      try {
        await attachScreenshots(user?.clinicId || '', ticket.id, draft.shots.map(s => s.blob));
      } catch (err) {
        notice = helpdeskErrorMessage(err);
      }
      onCreated(ticket, notice);
    } catch (err) {
      setError(helpdeskErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} onPaste={e => { const files = pastedImages(e); if (files.length) { e.preventDefault(); void addFiles(files); } }} className="p-4 space-y-4" noValidate>
      <p className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-200">
        <CircleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <span>{PRIVACY_WARNING}</span>
      </p>
      <div>
        <label htmlFor="hd-category" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">What is this about?</label>
        <select id="hd-category" value={category} onChange={e => setCategory(e.target.value as TicketCategory)} className={`${field} min-h-11`}>
          {TICKET_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="hd-subject" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Title</label>
        <input id="hd-subject" value={subject} onChange={e => setSubject(e.target.value)} maxLength={SUBJECT_MAX} autoComplete="off" autoFocus className={`${field} min-h-11`} placeholder="For example: the prescription print is cut off" />
      </div>
      <div>
        <label htmlFor="hd-body" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">What happened?</label>
        <textarea id="hd-body" value={body} onChange={e => setBody(e.target.value)} maxLength={BODY_MAX} rows={6} className={`${field} py-2 resize-y`} placeholder="Tell us what you did, what you expected, and what you saw instead." />
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 text-right">{body.length} / {BODY_MAX}</p>
      </div>
      <ScreenshotPicker shots={draft.shots} onAdd={files => void addFiles(files)} onRemove={removeShot} disabled={busy} problem={shotProblem} />
      <p className="text-[11px] text-slate-500 dark:text-slate-400">We also send the screen you were on and your browser type, so you do not have to describe them.</p>
      <ErrorLine text={error} />
      <div className="flex justify-end">
        <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Sending' : 'Send ticket'}</button>
      </div>
    </form>
  );
};

const Thread: React.FC<{ id: string; notice?: string; reply: string; setReply: (text: string) => void }> = ({ id, notice, reply, setReply }) => {
  const { refreshUnread } = useHelpDesk();
  const { user } = useAuth();
  const [shots, setShots] = useState<PendingShot[]>([]);
  const [shotProblem, setShotProblem] = useState('');
  const shotsRef = useRef(shots);
  shotsRef.current = shots;
  useEffect(() => () => releaseShots(shotsRef.current), []);
  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    const result = await addShots(files, shotsRef.current);
    setShots(result.shots);
    setShotProblem(result.problem);
  };
  const removeShot = (sid: string) => setShots(cur => { releaseShots(cur.filter(s => s.id === sid)); return cur.filter(s => s.id !== sid); });
  const [thread, setThread] = useState<TicketThread | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const count = thread?.messages.length ?? 0;

  const load = useCallback(() => {
    getTicket(id)
      .then(t => { setThread(t); setError(''); refreshUnread(); })
      .catch(err => setError(helpdeskErrorMessage(err)));
  }, [id, refreshUnread]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [count]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problem = validateDraft(null, reply);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError('');
    try {
      await replyToTicket(id, reply.trim());
      setReply('');
      try {
        await attachScreenshots(user?.clinicId || '', id, shots.map(s => s.blob));
      } catch (err) {
        setError(helpdeskErrorMessage(err));
      }
      releaseShots(shots);
      setShots([]);
      load();
    } catch (err) {
      setError(helpdeskErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const solve = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await markTicketSolved(id);
      load();
    } catch (err) {
      setError(helpdeskErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!thread) {
    return error
      ? <div className="p-4"><ErrorLine text={error} /></div>
      : <p role="status" className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Loading the ticket</p>;
  }

  const { ticket, messages } = thread;
  const closed = ticket.status === 'closed';

  return (
    <div className="p-4 space-y-4">
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{formatTicketNo(ticket.ticketNo)}</span>
          <StatusChip status={ticket.status} />
        </div>
        <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white break-words">{ticket.subject}</h3>
      </div>

      <ol className="space-y-3" aria-label="Messages">
        {messages.map(m => m.authorKind === 'system' ? (
          <li key={m.id} className="text-center text-[11px] text-slate-500 dark:text-slate-400">{m.body} {formatWhen(m.createdAt)}</li>
        ) : (
          <li key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[88%] rounded-xl px-3 py-2 border ${
              m.authorKind === 'admin'
                ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800/60'
                : m.mine
                  ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'}`}>
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                {m.authorKind === 'admin' ? 'HomeOS Support' : m.mine ? 'You' : 'Someone in your clinic'}
                <span className="font-normal"> · {formatWhen(m.createdAt)}</span>
              </div>
              <p className="mt-0.5 text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">{m.body}</p>
              {m.attachments && m.attachments.length > 0 && <MessageScreenshots paths={m.attachments} />}
            </div>
          </li>
        ))}
        <div ref={endRef} />
      </ol>

      {notice && <ErrorLine text={notice} />}
      <ErrorLine text={error} />

      {closed ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">This ticket is closed. Open a new ticket if you still need help.</p>
      ) : (
        <form onSubmit={send} onPaste={e => { const files = pastedImages(e); if (files.length) { e.preventDefault(); void addFiles(files); } }} className="space-y-2" noValidate>
          <label htmlFor="hd-reply" className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
            {ticket.status === 'solved' ? 'Still need help? Replying reopens this ticket.' : 'Your reply'}
          </label>
          <textarea id="hd-reply" value={reply} onChange={e => setReply(e.target.value)} maxLength={BODY_MAX} rows={3} className={`${field} py-2 resize-y`} />
          <ScreenshotPicker shots={shots} onAdd={files => void addFiles(files)} onRemove={removeShot} disabled={busy} problem={shotProblem} />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{PRIVACY_WARNING}</p>
          <div className="flex flex-wrap justify-end gap-2">
            {(ticket.status === 'open' || ticket.status === 'waiting_on_clinic') && (
              <button type="button" onClick={() => void solve()} disabled={busy} className={quietButton}>Mark as solved</button>
            )}
            <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Sending' : 'Send reply'}</button>
          </div>
        </form>
      )}
    </div>
  );
};
