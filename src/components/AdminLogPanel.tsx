import React, { useEffect, useState } from 'react';
import { fetchAdminLog, AdminLogRow } from '../services/adminService';

// Plain words for each logged action. Order = order in the filter list.
const ACTION_LABEL: Record<string, string> = {
  pin_set: 'Set a PIN',
  pin_revoke: 'Revoked a PIN',
  pin_check: 'Checked a PIN',
  person_suspend: 'Suspended someone',
  person_unsuspend: 'Turned someone back on',
  person_remove: 'Removed a person',
  admin_add: 'Made an admin',
  admin_remove: 'Removed an admin',
  clinic_wipe: 'Wiped a clinic',
  patient_search: 'Searched patients',
  doctor_directory: 'Browsed doctors',
  directory_overview: 'Opened the overview',
  helpdesk_inbox: 'Looked at help desk tickets',
  helpdesk_view: 'Opened a help desk ticket',
  helpdesk_reply: 'Replied on a help desk ticket',
  helpdesk_status: 'Changed a ticket status',
  admin_manage_denied: 'Refused',
};
// Actions that delete or hand out power, or were refused: shown in red so they stand out when scanning.
const LOUD = new Set(['person_remove', 'clinic_wipe', 'admin_add', 'admin_remove', 'admin_manage_denied']);

const REASON: Record<string, string> = {
  CANNOT_REMOVE_SELF: 'tried to remove themselves',
  CANNOT_SUSPEND_SELF: 'tried to suspend themselves',
  IS_ADMIN: 'target is an admin',
  LAST_ADMIN: 'last admin',
  NO_ACCOUNT: 'no such account',
  NOT_AN_ADMIN: 'not an admin',
  EMAIL_NOT_CONFIRMED: 'email not confirmed',
  CONFIRM_MISMATCH: 'typed confirmation did not match',
  PROTECTED_CLINIC: 'PEACE is protected',
  CLINIC_NOT_FOUND: 'no such clinic',
  NOTHING_TO_REVOKE: 'no unused PIN',
  PIN_FORMAT: 'bad PIN format',
};

/** One readable line from the stored detail. Only what the server logged: emails, clinic codes, counts. */
function describe(l: AdminLogRow): string {
  const d = l.detail || {};
  switch (l.action) {
    case 'clinic_wipe':
      return `${d.code}: ${d.patients ?? 0} patients, ${d.visits ?? 0} visits, ${d.members ?? 0} people`;
    case 'person_remove':
      return `${d.email}${d.orphanedClinics?.length ? `; left without an owner: ${d.orphanedClinics.join(', ')}` : ''}`;
    case 'patient_search':
      return `by ${d.kind || 'name'}${d.clinic ? ` in ${d.clinic}` : d.clinicId ? ' in a selected clinic' : d.doctorId ? ' in a doctor’s clinics' : ' in all clinics'}, ${d.results ?? 0} found`;
    case 'helpdesk_view':
      return `ticket #${d.ticketNo ?? '?'}`;
    case 'helpdesk_reply':
      return `ticket #${d.ticketNo ?? '?'}${d.internal ? ' (internal note)' : ''}${d.status ? `, set to ${d.status}` : ''}`;
    case 'helpdesk_status':
      return `ticket #${d.ticketNo ?? '?'}: ${d.from} to ${d.to}`;
    case 'helpdesk_inbox':
      return `${d.filter}${d.searched ? ', searched' : ''}, ${d.results ?? 0} shown`;
    case 'directory_overview':
      return `${d.clinics ?? 0} clinics, ${d.patients ?? 0} patients in total`;
    case 'doctor_directory':
      return `${d.filtered ? 'Filtered doctor list' : 'Doctor list'}, ${d.results ?? 0} shown`;
    case 'admin_manage_denied': {
      const what = String(d.route || '').replace('/api/admin/', '');
      return `${what} for ${d.email || d.code || '?'}: ${REASON[d.reason] || d.reason || 'refused'}`;
    }
    default:
      return d.email || '';
  }
}

/**
 * Read-only view of every admin action (who did what, when). The server writes a row before each change and
 * refuses the change if it cannot, so this list is complete for changes made through the panel.
 */
export const AdminLogPanel: React.FC = () => {
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AdminLogRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // New filter: start again from the newest row. Text waits a moment so typing does not send a request per key.
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setBusy(true);
      setError('');
      fetchAdminLog({ action, q: q.trim() })
        .then(r => { if (live) { setRows(r.logs); setMore(r.more); } })
        .catch(e => { if (live) setError(e.message); })
        .finally(() => { if (live) setBusy(false); });
    }, q ? 350 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [action, q]);

  const older = async () => {
    if (!rows?.length) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetchAdminLog({ action, q: q.trim(), before: rows[rows.length - 1].id });
      setRows([...rows, ...r.logs]);
      setMore(r.more);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <div>
          <label htmlFor="log-action" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">What</label>
          <select
            id="log-action"
            value={action}
            onChange={e => setAction(e.target.value)}
            className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
          >
            <option value="">Everything</option>
            {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[16rem]">
          <label htmlFor="log-q" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Admin email, person's email or clinic code</label>
          <input
            id="log-q"
            type="search"
            value={q}
            onChange={e => setQ(e.target.value)}
            autoComplete="off"
            className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
          />
        </div>
      </div>

      <div aria-live="polite">
        {error && <p role="alert" className="mb-3 text-sm text-rose-700 dark:text-rose-400">{error}</p>}
        {!rows && busy && <p className="text-sm text-slate-500">Loading</p>}
        {rows && rows.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-400">Nothing matches.</p>}
      </div>

      {rows && rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="px-3 py-2 font-semibold">When</th>
                <th className="px-3 py-2 font-semibold">Admin</th>
                <th className="px-3 py-2 font-semibold">What</th>
                <th className="px-3 py-2 font-semibold">About</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(l => (
                <tr key={l.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{new Date(l.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2 break-all">{l.adminEmail}</td>
                  <td className={`px-3 py-2 whitespace-nowrap ${LOUD.has(l.action) ? 'font-semibold text-rose-700 dark:text-rose-400' : ''}`}>{ACTION_LABEL[l.action] || l.action}</td>
                  <td className="px-3 py-2 break-all text-slate-700 dark:text-slate-300">{describe(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void older()}
          className="mt-3 min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60"
        >
          {busy ? 'Loading' : 'Show older'}
        </button>
      )}
      <p className="mt-3 text-xs text-slate-500">Every change made in this panel is written here first; if it cannot be written, the change is refused. Refused attempts are listed too. Patient searches record only the kind of search and how many were found, never the words typed.</p>
    </section>
  );
};
