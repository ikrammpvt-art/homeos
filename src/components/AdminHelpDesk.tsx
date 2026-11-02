import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  adminHelpdeskMessage, fetchAdminInbox, fetchAdminTicket, sendAdminReply, setAdminTicketStatus,
  type AdminInbox, type AdminTicketRow, type AdminTicketStatus, type AdminTicketView, type InboxFilter,
} from '../services/adminHelpdeskService';
import { MessageScreenshots } from './HelpDeskScreenshots';
import { TICKET_CATEGORIES, formatTicketNo, formatWhen } from '../utils/helpdesk';

const REFRESH_MS = 60_000;
const control = 'min-h-11 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';
const primary = 'min-h-11 px-4 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-50';
const card = 'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900';

const STATUS: Record<AdminTicketStatus, { label: string; style: string }> = {
  open: { label: 'Open', style: 'bg-teal-50 text-teal-900 border-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:border-teal-800' },
  waiting_on_clinic: { label: 'Waiting on clinic', style: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800' },
  solved: { label: 'Solved', style: 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800' },
  closed: { label: 'Closed', style: 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700' },
};
const FILTERS: { value: InboxFilter; label: string; count: keyof AdminInbox['counts'] }[] = [
  { value: 'needs_reply', label: 'Needs reply', count: 'needsReply' },
  { value: 'active', label: 'Active', count: 'active' },
  { value: 'solved', label: 'Solved', count: 'solved' },
  { value: 'closed', label: 'Closed', count: 'closed' },
  { value: 'all', label: 'All', count: 'all' },
];
const ROLE: Record<string, string> = { owner: 'Clinic owner', doctor: 'Doctor', receptionist: 'Front desk' };
const categoryLabel = (c: string) => TICKET_CATEGORIES.find(x => x.value === c)?.label || c;

const StatusChip: React.FC<{ status: AdminTicketStatus }> = ({ status }) => (
  <span className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${STATUS[status]?.style || STATUS.closed.style}`}>
    {STATUS[status]?.label || status}
  </span>
);

/** Every clinic's help desk tickets: who raised them, the conversation, replies, notes and status. */
export const AdminHelpDesk: React.FC = () => {
  const [filter, setFilter] = useState<InboxFilter>('needs_reply');
  const [query, setQuery] = useState('');
  const [inbox, setInbox] = useState<AdminInbox | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const next = await fetchAdminInbox(filter, query);
      if (generation.current === mine) { setInbox(next); setError(''); }
    } catch (e) {
      if (generation.current === mine) setError(e instanceof Error ? e.message : adminHelpdeskMessage(''));
    }
  }, [filter, query]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);
  useEffect(() => {
    const tick = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => clearInterval(tick);
  }, [load]);

  const more = async () => {
    if (!inbox?.nextCursor) return;
    try {
      const next = await fetchAdminInbox(filter, query, inbox.nextCursor);
      setInbox(cur => cur ? { ...next, tickets: [...cur.tickets, ...next.tickets.filter(t => !cur.tickets.some(c => c.id === t.id))] } : next);
    } catch (e) { setError(e instanceof Error ? e.message : adminHelpdeskMessage('')); }
  };

  if (openId) return <AdminTicket id={openId} onBack={() => { setOpenId(null); void load(); }} />;

  return (
    <section aria-label="Help desk inbox" className="space-y-4">
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {FILTERS.map(f => (
          <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
            className={`min-h-11 px-3 rounded-lg border text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${filter === f.value
              ? 'bg-teal-800 text-white border-teal-800 dark:bg-teal-700 dark:border-teal-700'
              : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
            {f.label}{inbox ? ` (${inbox.counts[f.count]})` : ''}
          </button>
        ))}
      </div>
      <div>
        <label htmlFor="admin-hd-search" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Search tickets</label>
        <input id="admin-hd-search" type="search" maxLength={60} value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Ticket number, title, clinic, person's name or email" className={`${control} w-full placeholder:text-slate-500 dark:placeholder:text-slate-400`} />
      </div>
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
      {!inbox && !error && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Loading tickets…</p>}
      {inbox && inbox.tickets.length === 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300">{query.trim() ? 'No ticket matches this search.' : filter === 'needs_reply' ? 'Nothing waiting for a reply.' : 'No tickets here.'}</p>
      )}
      {inbox && inbox.tickets.length > 0 && (
        <ul className="space-y-2" aria-label="Tickets">
          {inbox.tickets.map(t => <TicketRow key={t.id} t={t} onOpen={() => setOpenId(t.id)} />)}
        </ul>
      )}
      {inbox?.hasMore && <button type="button" className={control} onClick={() => void more()}>Load more tickets</button>}
      <p className="text-xs text-slate-600 dark:text-slate-300">Refreshes every minute while this page is open. Opening a ticket is written to the admin log.</p>
    </section>
  );
};

const TicketRow: React.FC<{ t: AdminTicketRow; onOpen: () => void }> = ({ t, onOpen }) => (
  <li>
    <button type="button" onClick={onOpen} className={`${card} w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{formatTicketNo(t.ticketNo)}</span>
        <StatusChip status={t.status} />
        {t.lastMessageBy === 'clinic' && t.status !== 'closed' && t.status !== 'solved' && <span className="text-xs font-semibold text-rose-700 dark:text-rose-400">Needs reply</span>}
        <span className="ml-auto text-xs text-slate-600 dark:text-slate-300">{formatWhen(t.lastMessageAt)}</span>
      </div>
      <p className="mt-1 font-semibold text-sm text-slate-900 dark:text-white break-words">{t.subject}</p>
      <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 break-words">
        <span className="font-semibold">{t.requester.name}</span> ({ROLE[t.requester.role || ''] || t.requester.role}) · {t.requester.email || 'no email'}
      </p>
      <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
        <span className="font-mono">{t.clinic?.code}</span> · {t.clinic?.name} · {categoryLabel(t.category)} · {t.messages} messages{t.screenshots ? ` · ${t.screenshots} screenshots` : ''}
      </p>
    </button>
  </li>
);

const AdminTicket: React.FC<{ id: string; onBack: () => void }> = ({ id, onBack }) => {
  const [view, setView] = useState<AdminTicketView | null>(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetchAdminTicket(id).then(v => { setView(v); setError(''); }).catch(e => setError(e instanceof Error ? e.message : adminHelpdeskMessage('')));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const run = async (action: () => Promise<AdminTicketView>, clear = false) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setView(await action());
      if (clear) { setReply(''); setInternal(false); }
    } catch (e) {
      setError(e instanceof Error ? e.message : adminHelpdeskMessage(''));
    } finally {
      setBusy(false);
    }
  };

  const send = (status: AdminTicketStatus | null) => {
    if (!reply.trim()) { setError('Write a message first.'); return; }
    void run(() => sendAdminReply(id, reply, internal, status), true);
  };

  const back = <button type="button" onClick={onBack} className={control}>Back to tickets</button>;
  if (!view) return <div className="space-y-3">{back}{error ? <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p> : <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Loading the ticket…</p>}</div>;

  const { ticket: t, context, messages } = view;
  const ctx = Object.entries(context || {}).filter(([, v]) => typeof v === 'string' || typeof v === 'number');

  return (
    <section aria-label={`Ticket ${formatTicketNo(t.ticketNo)}`} className="space-y-4">
      {back}
      <div className={`${card} p-4 space-y-2`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{formatTicketNo(t.ticketNo)}</span>
          <StatusChip status={t.status} />
          <span className="text-xs text-slate-600 dark:text-slate-300">{categoryLabel(t.category)} · opened {formatWhen(t.createdAt)}</span>
        </div>
        <h3 className="text-base font-bold text-slate-900 dark:text-white break-words">{t.subject}</h3>
        <dl className="grid grid-cols-1 min-[640px]:grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <div><dt className="text-xs font-semibold text-slate-600 dark:text-slate-300">Raised by</dt>
            <dd className="text-slate-900 dark:text-white break-words">{t.requester.name} <span className="text-slate-600 dark:text-slate-300">({ROLE[t.requester.role || ''] || t.requester.role})</span></dd></div>
          <div><dt className="text-xs font-semibold text-slate-600 dark:text-slate-300">Email</dt>
            <dd className="break-all">{t.requester.email ? <a className="text-teal-800 dark:text-teal-300 underline" href={`mailto:${t.requester.email}`}>{t.requester.email}</a> : 'Not available'}</dd></div>
          <div><dt className="text-xs font-semibold text-slate-600 dark:text-slate-300">Clinic</dt>
            <dd className="break-words"><span className="font-mono">{t.clinic?.code}</span> · {t.clinic?.name}</dd></div>
          {ctx.length > 0 && <div><dt className="text-xs font-semibold text-slate-600 dark:text-slate-300">Sent from</dt>
            <dd className="text-xs text-slate-700 dark:text-slate-300 break-words">{ctx.map(([k, v]) => `${k}: ${v}`).join(' · ')}</dd></div>}
        </dl>
        <div role="group" aria-label="Change status" className="flex flex-wrap gap-2 pt-1">
          {(['waiting_on_clinic', 'solved', 'closed', 'open'] as AdminTicketStatus[]).filter(s => s !== t.status).map(s => (
            <button key={s} type="button" disabled={busy} className={control} onClick={() => void run(() => setAdminTicketStatus(id, s))}>
              {s === 'open' ? 'Reopen' : s === 'waiting_on_clinic' ? 'Waiting on clinic' : s === 'solved' ? 'Mark solved' : 'Close'}
            </button>
          ))}
        </div>
      </div>

      <ol className="space-y-3" aria-label="Conversation">
        {messages.map(m => m.authorKind === 'system' ? (
          <li key={m.id} className="text-center text-xs text-slate-600 dark:text-slate-300">{m.body} {formatWhen(m.createdAt)}</li>
        ) : (
          <li key={m.id} className={`flex ${m.authorKind === 'admin' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[88%] rounded-xl px-3 py-2 border ${m.internal
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800'
              : m.authorKind === 'admin' ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'}`}>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {m.internal ? 'Internal note · ' : ''}{m.author?.name || (m.authorKind === 'admin' ? 'Admin' : 'Clinic')}
                {m.authorKind === 'admin' && !m.internal ? ' (clinic sees "HomeOS Support")' : ''}
                <span className="font-normal"> · {formatWhen(m.createdAt)}</span>
              </div>
              <p className="mt-0.5 text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">{m.body}</p>
              {m.attachments.length > 0 && <MessageScreenshots paths={m.attachments} />}
            </div>
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}

      <form className={`${card} p-4 space-y-2`} onSubmit={e => { e.preventDefault(); send(null); }} noValidate>
        <label htmlFor="admin-hd-reply" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{internal ? 'Internal note (the clinic never sees this)' : 'Reply to the clinic'}</label>
        <textarea id="admin-hd-reply" value={reply} onChange={e => setReply(e.target.value)} maxLength={5000} rows={4} className={`${control} w-full resize-y`} />
        <label className="inline-flex items-center gap-2 min-h-11 text-sm text-slate-800 dark:text-slate-200">
          <input type="checkbox" checked={internal} onChange={e => setInternal(e.target.checked)} className="w-5 h-5" />
          Internal note only
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          {!internal && <button type="button" disabled={busy} className={control} onClick={() => send('solved')}>Send and mark solved</button>}
          <button type="submit" disabled={busy} className={primary}>{busy ? 'Sending…' : internal ? 'Save note' : 'Send reply'}</button>
        </div>
      </form>
    </section>
  );
};
