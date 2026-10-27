import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  fetchAdminClinics, fetchAdminMembers, fetchAdminAudit, searchAdminPatients, fetchAdminSheets,
  fetchAdminPins, fetchAdminPeople, issueAdminPin,
  fetchAdminAdmins, addAdmin, removeAdmin, revokeAdminPin, setPersonSuspended, checkAdminPin, removePerson, wipeClinic,
  AdminClinicRow, AdminMemberRow, AdminAuditRow, AdminPatientRow, AdminPinRow, AdminPersonRow, AdminAdminRow, AdminSheetRow,
} from '../services/adminService';
import { fullPrn } from '../utils/prn';
import { TypedConfirmDialog } from './AdminConfirmDialog';
import { AdminPersonPanel } from './AdminPersonPanel';
import { AdminLogPanel } from './AdminLogPanel';

const ACTIVATION_LABEL: Record<string, string> = {
  activated: 'Active',
  pending: 'Waiting for PIN',
  locked: 'Locked',
  none: 'No PIN set',
};
const SHEET_STATE: Record<AdminSheetRow['state'], { label: string; tone: string }> = {
  reconnect: { label: 'Reconnect needed', tone: 'text-rose-700 dark:text-rose-400' },
  error: { label: 'Error', tone: 'text-rose-700 dark:text-rose-400' },
  waiting: { label: 'Connected, first copy pending', tone: 'text-amber-700 dark:text-amber-400' },
  ok: { label: 'Working', tone: 'text-emerald-700 dark:text-emerald-400' },
  none: { label: 'Not connected', tone: 'text-slate-500' },
};

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', doctor: 'Doctor', receptionist: 'Front desk' };

/**
 * Platform admin view. It is only rendered for a user the server confirmed as a platform admin, and
 * every call here is checked again by the server. It shows clinics, people, patient finder results
 * (name, PRN, phone, clinic) and activation PINs; it never shows medical records.
 */
export const AdminPanel: React.FC<{ canClose: boolean }> = ({ canClose }) => {
  const { setIsAdminPanelOpen, logout, sessionEmail } = useAuth();
  const [tab, setTab] = useState<'clinics' | 'sheets' | 'people' | 'person' | 'pins' | 'admins' | 'patients' | 'audit' | 'log'>('clinics');
  const [sheetRows, setSheetRows] = useState<AdminSheetRow[] | null>(null);
  const [personQuery, setPersonQuery] = useState('');
  const [clinics, setClinics] = useState<AdminClinicRow[] | null>(null);
  const [audit, setAudit] = useState<AdminAuditRow[] | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [members, setMembers] = useState<AdminMemberRow[] | null>(null);
  const [error, setError] = useState('');
  const [find, setFind] = useState('');
  const [findClinic, setFindClinic] = useState('');
  const [found, setFound] = useState<AdminPatientRow[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [people, setPeople] = useState<AdminPersonRow[] | null>(null);
  const [peopleQuery, setPeopleQuery] = useState('');
  const [pins, setPins] = useState<AdminPinRow[] | null>(null);
  const [pinEmail, setPinEmail] = useState('');
  const [pinValue, setPinValue] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [issued, setIssued] = useState<{ email: string; pin?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [checkEmail, setCheckEmail] = useState('');
  const [checkValue, setCheckValue] = useState('');
  const [checkResult, setCheckResult] = useState('');
  const [admins, setAdmins] = useState<AdminAdminRow[] | null>(null);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminBusy, setAdminBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [suspendEmail, setSuspendEmail] = useState('');
  const [dialog, setDialog] = useState<null | { kind: 'remove'; email: string } | { kind: 'wipe'; code: string; name: string }>(null);

  // Search a moment after typing stops. Clinics are needed for the clinic picker.
  useEffect(() => {
    if (tab !== 'patients') return;
    if (!clinics) fetchAdminClinics().then(setClinics).catch(e => setError(e.message));
    const q = find.trim();
    if (q.length < 2) { setFound(null); setFinding(false); return; }
    setFinding(true);
    const t = setTimeout(() => {
      searchAdminPatients(q, findClinic)
        .then(rows => { setFound(rows); setError(''); })
        .catch(e => setError(e.message))
        .finally(() => setFinding(false));
    }, 350);
    return () => clearTimeout(t);
  }, [tab, find, findClinic]);

  useEffect(() => {
    setError('');
    setNotice('');
    setCheckResult('');
    if (tab === 'clinics' && !clinics) fetchAdminClinics().then(setClinics).catch(e => setError(e.message));
    if (tab === 'audit' && !audit) fetchAdminAudit().then(setAudit).catch(e => setError(e.message));
    if (tab === 'sheets' && !sheetRows) fetchAdminSheets().then(setSheetRows).catch(e => setError(e.message));
  }, [tab, clinics, audit, sheetRows]);

  // People across all clinics, searched a moment after typing stops.
  useEffect(() => {
    if (tab !== 'people') return;
    const t = setTimeout(() => {
      fetchAdminPeople(peopleQuery.trim())
        .then(rows => { setPeople(rows); setError(''); })
        .catch(e => setError(e.message));
    }, 300);
    return () => clearTimeout(t);
  }, [tab, peopleQuery]);

  useEffect(() => {
    if (tab === 'pins' && !pins) fetchAdminPins().then(setPins).catch(e => setError(e.message));
  }, [tab, pins]);

  useEffect(() => {
    if (tab === 'admins' && !admins) fetchAdminAdmins().then(setAdmins).catch(e => setError(e.message));
  }, [tab, admins]);

  // One place for the small actions: run it, show the result, reload what changed.
  const act = async (work: () => Promise<string | void>, reload: () => Promise<void>) => {
    setAdminBusy(true);
    setError('');
    setNotice('');
    try {
      const msg = await work();
      if (msg) setNotice(msg);
      await reload();
    } catch (e: any) {
      setError(e.message || 'Something went wrong.');
    } finally {
      setAdminBusy(false);
    }
  };
  const reloadAdmins = async () => setAdmins(await fetchAdminAdmins());
  const reloadPins = async () => setPins(await fetchAdminPins());
  const reloadPeople = async () => setPeople(await fetchAdminPeople(peopleQuery.trim()));

  const addNewAdmin = () => {
    const email = newAdminEmail.trim();
    if (!email) return;
    void act(async () => { await addAdmin(email); setNewAdminEmail(''); return `${email.toLowerCase()} is now an admin.`; }, reloadAdmins);
  };
  const removeOneAdmin = (email: string) => {
    if (!window.confirm(`Remove ${email} as an admin? They lose the admin panel at once. Their own login and clinic stay.`)) return;
    void act(async () => { await removeAdmin(email); return `${email} is no longer an admin.`; }, reloadAdmins);
  };
  const revokePin = (email: string) => {
    if (!window.confirm(`Revoke the unused PIN for ${email}? They will need a new PIN to get in.`)) return;
    void act(async () => { await revokeAdminPin(email); return `The PIN for ${email} was revoked.`; }, reloadPins);
  };
  const toggleSuspend = (p: AdminPersonRow) => {
    const suspend = !p.suspended;
    const ask = suspend
      ? `Suspend ${p.email}? They are signed out of clinic data at once and cannot sign in. Nothing is deleted. Turn them back on later and everything returns, with no new PIN.`
      : `Turn ${p.email} back on? They can sign in again and all their records are back. No new PIN is needed.`;
    if (!window.confirm(ask)) return;
    void act(async () => { await setPersonSuspended(p.email, suspend); return suspend ? `${p.email} is suspended.` : `${p.email} is turned back on.`; }, async () => { await reloadPeople(); if (pins) await reloadPins(); });
  };
  const askRemove = (p: AdminPersonRow) => setDialog({ kind: 'remove', email: p.email });
  const askWipe = (p: AdminPersonRow) => {
    if (!clinics) fetchAdminClinics().then(setClinics).catch(e => setError(e.message));
    setDialog({ kind: 'wipe', code: p.clinicCode, name: p.clinicName });
  };
  const confirmDialog = (typed: string) => {
    const d = dialog;
    if (!d) return;
    if (d.kind === 'remove') {
      void act(async () => {
        const r = await removePerson(d.email, typed);
        setDialog(null);
        return `${d.email} was removed.${r.orphanedClinics.length ? ` Clinic ${r.orphanedClinics.join(', ')} now has no owner; its records are untouched.` : ''}`;
      }, async () => { await reloadPeople(); setPins(null); setAdmins(null); });
    } else {
      void act(async () => {
        const r = await wipeClinic(d.code, typed);
        setDialog(null);
        return `Clinic ${d.code} was deleted: ${r.patients} patients, ${r.visits} visits, ${r.photos} photos.`;
      }, async () => { await reloadPeople(); setClinics(null); });
    }
  };

  // For people the list above does not show (an account with no clinic yet).
  const suspendByEmail = (suspend: boolean) => {
    const email = suspendEmail.trim();
    if (!email) return;
    const ask = suspend
      ? `Suspend ${email}? They lose access at once and cannot sign in.`
      : `Turn ${email} back on? They can sign in again. No new PIN is needed.`;
    if (!window.confirm(ask)) return;
    void act(async () => { await setPersonSuspended(email, suspend); setSuspendEmail(''); return suspend ? `${email.toLowerCase()} is suspended.` : `${email.toLowerCase()} is turned back on.`; }, async () => { await reloadPeople(); if (pins) await reloadPins(); });
  };
  const runCheck = (e: React.FormEvent) => {
    e.preventDefault();
    setCheckResult('');
    void act(async () => {
      const r = await checkAdminPin(checkEmail.trim(), checkValue);
      setCheckResult(r.status === 'none' ? 'No PIN is saved for that email.' : r.match ? 'Match. This is the PIN that was saved.' : r.status === 'activated' ? 'That PIN was already used, so nothing is left to compare.' : 'No match.');
      setCheckValue('');
    }, async () => {});
  };

  const issuePin = async (email: string, typed?: string) => {
    setPinBusy(true);
    setError('');
    setIssued(null);
    try {
      const pin = await issueAdminPin(email, typed);
      setIssued({ email, pin });
      setPinEmail('');
      setPinValue('');
      setPins(await fetchAdminPins());
    } catch (e: any) {
      setError(e.message || 'Could not set the PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  // Open the Person tab on one person (from a row in People, Access PINs or a clinic's people).
  const openPerson = (q: string) => { setPersonQuery(q); setTab('person'); };
  // Something changed on the Person tab: the lists here must reload next time they are opened.
  const personChanged = () => { setPeople(null); setPins(null); setAdmins(null); setClinics(null); setMembers(null); setSelected(''); };

  const openClinic = (code: string) => {
    setSelected(code);
    setMembers(null);
    fetchAdminMembers(code).then(setMembers).catch(e => setError(e.message));
  };

  const tabClass = (active: boolean) =>
    `min-h-11 px-4 text-sm font-semibold border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
      active ? 'border-teal-700 text-teal-800 dark:text-teal-300' : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900'
    }`;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-lg font-bold tracking-tight">Platform admin</h1>
          <p className="text-xs text-slate-500">{sessionEmail}</p>
        </div>
        <div className="flex items-center gap-2">
          {canClose && (
            <button type="button" onClick={() => setIsAdminPanelOpen(false)} className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
              Back to clinic
            </button>
          )}
          <button type="button" onClick={logout} className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
            Sign out
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5">
        <div role="tablist" className="flex flex-wrap border-b border-slate-200 dark:border-slate-800 mb-4">
          <button role="tab" aria-selected={tab === 'clinics'} className={tabClass(tab === 'clinics')} onClick={() => setTab('clinics')}>Clinics</button>
          <button role="tab" aria-selected={tab === 'sheets'} className={tabClass(tab === 'sheets')} onClick={() => setTab('sheets')}>Sheets</button>
          <button role="tab" aria-selected={tab === 'people'} className={tabClass(tab === 'people')} onClick={() => setTab('people')}>People</button>
          <button role="tab" aria-selected={tab === 'person'} className={tabClass(tab === 'person')} onClick={() => setTab('person')}>Person</button>
          <button role="tab" aria-selected={tab === 'pins'} className={tabClass(tab === 'pins')} onClick={() => setTab('pins')}>Access PINs</button>
          <button role="tab" aria-selected={tab === 'admins'} className={tabClass(tab === 'admins')} onClick={() => setTab('admins')}>Admins</button>
          <button role="tab" aria-selected={tab === 'patients'} className={tabClass(tab === 'patients')} onClick={() => setTab('patients')}>Find patient</button>
          <button role="tab" aria-selected={tab === 'audit'} className={tabClass(tab === 'audit')} onClick={() => setTab('audit')}>Recent changes</button>
          <button role="tab" aria-selected={tab === 'log'} className={tabClass(tab === 'log')} onClick={() => setTab('log')}>Admin log</button>
        </div>

        {error && <p role="alert" className="mb-3 text-sm text-rose-700 dark:text-rose-400">{error}</p>}

        {tab === 'clinics' && (
          <>
            {!clinics && !error && <p className="text-sm text-slate-500">Loading</p>}
            {clinics && clinics.length === 0 && <p className="text-sm text-slate-600">No clinics yet.</p>}
            {clinics && clinics.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Code</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold text-right">People</th>
                      <th className="px-3 py-2 font-semibold text-right">Patients</th>
                      <th className="px-3 py-2 font-semibold text-right">Visits</th>
                      <th className="px-3 py-2 font-semibold">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clinics.map(c => (
                      <tr key={c.code} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-1 font-mono">
                          <button type="button" onClick={() => openClinic(c.code)} className="min-h-11 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded">
                            {c.code}
                          </button>
                        </td>
                        <td className="px-3 py-2">{c.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.members}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.patients}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{c.visits}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{new Date(c.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selected && (
              <section className="mt-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4" aria-live="polite">
                <h2 className="text-sm font-semibold mb-2">People in {selected}</h2>
                {!members && <p className="text-sm text-slate-500">Loading</p>}
                {members && (
                  <ul className="text-sm divide-y divide-slate-100 dark:divide-slate-800">
                    {members.map((m, i) => (
                      <li key={i} className="flex items-center justify-between gap-3 py-1">
                        <span className="truncate">{m.email || 'Unknown'}</span>
                        <span className="flex items-center gap-3 shrink-0">
                          <span className="text-slate-500">{ROLE_LABEL[m.role] || m.role}</span>
                          {m.email && <button type="button" onClick={() => openPerson(m.email)} className="min-h-11 px-2 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded">Open</button>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-slate-500">Patient records are not shown here.</p>
              </section>
            )}
          </>
        )}

        {tab === 'sheets' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {sheetRows
                  ? `${sheetRows.filter(s => s.state !== 'none').length} of ${sheetRows.length} clinics connected · ${sheetRows.filter(s => s.state === 'error' || s.state === 'reconnect').length} need attention`
                  : 'Loading'}
              </p>
              <button
                type="button"
                onClick={() => { setSheetRows(null); }}
                className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
              >
                Refresh
              </button>
            </div>
            {sheetRows && sheetRows.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Code</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold">Where</th>
                      <th className="px-3 py-2 font-semibold">Tab</th>
                      <th className="px-3 py-2 font-semibold">Last copied</th>
                      <th className="px-3 py-2 font-semibold">Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheetRows.map(s => (
                      <tr key={s.code} className="border-b last:border-0 border-slate-100 dark:border-slate-800 align-top">
                        <td className="px-3 py-2 font-mono">{s.code}</td>
                        <td className="px-3 py-2">{s.name}</td>
                        <td className={`px-3 py-2 whitespace-nowrap font-medium ${SHEET_STATE[s.state].tone}`}>{SHEET_STATE[s.state].label}</td>
                        <td className="px-3 py-2 break-all">
                          {s.state === 'none' ? '' : s.mode === 'google' ? `Google Drive of ${s.googleEmail || 'unknown'}` : 'Shared sheet (robot)'}
                          {s.master ? ' · master' : ''}
                        </td>
                        <td className="px-3 py-2">{s.tab || ''}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{s.state === 'none' ? '' : s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleString() : 'Not yet'}</td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                          {s.lastError}
                          {s.retryAt ? ` (retry after ${new Date(s.retryAt).toLocaleTimeString()})` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">Status only. Sheet links and patient records are not shown here.</p>
          </>
        )}

        {tab === 'people' && (
          <section>
            <label htmlFor="admin-people" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Name, email, role or clinic</label>
            <input
              id="admin-people"
              type="search"
              value={peopleQuery}
              onChange={e => setPeopleQuery(e.target.value)}
              placeholder="Example: PEACE or doctor"
              className="w-full max-w-md min-h-11 px-3 mb-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
            />
            {!people && !error && <p className="text-sm text-slate-500">Loading</p>}
            {people && people.length === 0 && <p className="text-sm text-slate-600">No one matches that.</p>}
            {people && people.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Name</th>
                      <th className="px-3 py-2 font-semibold">Email</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold">Role</th>
                      <th className="px-3 py-2 font-semibold">Access</th>
                      <th className="px-3 py-2 font-semibold">Last sign-in</th>
                      <th className="px-3 py-2 font-semibold"><span className="sr-only">Action</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map(p => (
                      <tr key={`${p.clinicCode}-${p.email}`} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2">{p.name || 'Not given'}</td>
                        <td className="px-3 py-2 break-all">{p.email}</td>
                        <td className="px-3 py-2"><span className="font-mono">{p.clinicCode}</span> <span className="text-slate-500">{p.clinicName}</span></td>
                        <td className="px-3 py-2">{ROLE_LABEL[p.role] || p.role}</td>
                        <td className="px-3 py-2">{p.suspended ? 'Suspended' : p.isAdmin ? 'Admin (no PIN needed)' : ACTIVATION_LABEL[p.activation]}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{p.lastSignInAt ? new Date(p.lastSignInAt).toLocaleDateString() : 'Never'}</td>
                        <td className="px-3 py-1 text-right">
                          <div className="flex flex-wrap justify-end gap-x-1">
                            <button
                              type="button"
                              onClick={() => openPerson(p.userId || p.email)}
                              className="min-h-11 px-2 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded"
                            >
                              Open
                            </button>
                            {!p.isAdmin && <button
                              type="button"
                              disabled={adminBusy}
                              onClick={() => toggleSuspend(p)}
                              className="min-h-11 px-2 text-rose-700 dark:text-rose-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 rounded disabled:opacity-60"
                            >
                              {p.suspended ? 'Turn back on' : 'Suspend'}
                            </button>}
                            {!p.isAdmin && <button
                              type="button"
                              disabled={adminBusy}
                              onClick={() => askRemove(p)}
                              className="min-h-11 px-2 text-rose-700 dark:text-rose-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 rounded disabled:opacity-60"
                            >
                              Remove
                            </button>}
                            {p.role === 'owner' && p.clinicCode !== 'PEACE' && <button
                              type="button"
                              disabled={adminBusy}
                              onClick={() => askWipe(p)}
                              className="min-h-11 px-2 font-semibold text-rose-800 dark:text-rose-300 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 rounded disabled:opacity-60"
                            >
                              Wipe clinic data
                            </button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div aria-live="polite">{notice && <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}</div>
            <div className="mt-5 flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[16rem]">
                <label htmlFor="suspend-email" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Suspend or turn on by email (for someone the list does not show)</label>
                <input
                  id="suspend-email"
                  type="email"
                  inputMode="email"
                  value={suspendEmail}
                  onChange={e => setSuspendEmail(e.target.value)}
                  autoComplete="off"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <button type="button" disabled={adminBusy || !suspendEmail.trim()} onClick={() => suspendByEmail(true)} className="min-h-11 px-4 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 disabled:opacity-60 disabled:cursor-not-allowed">Suspend</button>
              <button type="button" disabled={adminBusy || !suspendEmail.trim()} onClick={() => suspendByEmail(false)} className="min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed">Turn back on</button>
            </div>
            <p className="mt-3 text-xs text-slate-500">Suspend turns access off and keeps every record; Turn back on restores it. Remove deletes the login only. Wipe clinic data deletes a clinic for good.</p>
            <p className="mt-1 text-xs text-slate-500">Names, roles and access only. Patient records stay inside the clinic.</p>
          </section>
        )}

        {tab === 'log' && <AdminLogPanel />}

        {tab === 'person' && <AdminPersonPanel query={personQuery} onChanged={personChanged} />}

        {tab === 'pins' && (
          <section>
            <form
              onSubmit={e => { e.preventDefault(); if (pinEmail.trim()) void issuePin(pinEmail.trim(), pinValue.trim()); }}
              className="flex flex-wrap items-end gap-3 mb-4"
              noValidate
            >
              <div className="flex-1 min-w-[16rem]">
                <label htmlFor="pin-email" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Email the person signs in with</label>
                <input
                  id="pin-email"
                  type="email"
                  inputMode="email"
                  value={pinEmail}
                  onChange={e => setPinEmail(e.target.value)}
                  autoComplete="off"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <div>
                <label htmlFor="pin-value" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">PIN (optional)</label>
                <input
                  id="pin-value"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinValue}
                  onChange={e => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Made for you"
                  autoComplete="off"
                  className="w-36 min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <button
                type="submit"
                disabled={pinBusy || !pinEmail.trim() || (pinValue !== '' && pinValue.length !== 6)}
                className="min-h-11 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {pinBusy ? 'Saving' : 'Set PIN'}
              </button>
            </form>
            <form onSubmit={runCheck} className="flex flex-wrap items-end gap-3 mb-4" noValidate>
              <div className="flex-1 min-w-[16rem]">
                <label htmlFor="check-email" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Check a PIN you wrote down: email</label>
                <input
                  id="check-email"
                  type="email"
                  inputMode="email"
                  value={checkEmail}
                  onChange={e => setCheckEmail(e.target.value)}
                  autoComplete="off"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <div>
                <label htmlFor="check-pin" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">PIN</label>
                <input
                  id="check-pin"
                  inputMode="numeric"
                  maxLength={6}
                  value={checkValue}
                  onChange={e => setCheckValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  autoComplete="off"
                  className="w-36 min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <button
                type="submit"
                disabled={adminBusy || !checkEmail.trim() || checkValue.length !== 6}
                className="min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                Check
              </button>
            </form>
            <div aria-live="polite">
              {checkResult && <p className="mb-4 text-sm font-semibold text-slate-800 dark:text-slate-200">{checkResult}</p>}
              {notice && <p className="mb-4 text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}
              {issued && (
                <p className="mb-4 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-sm text-emerald-900 dark:text-emerald-200">
                  {issued.pin
                    ? <>PIN for {issued.email}: <span className="font-mono font-bold tracking-widest">{issued.pin}</span>. It is shown only now. Give it to them in private.{' '}
                      <button
                        type="button"
                        onClick={() => { void navigator.clipboard?.writeText(issued.pin || '').then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}
                        className="min-h-11 px-2 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded"
                      >
                        {copied ? 'Copied' : 'Copy'}
                      </button></>
                    : <>PIN saved for {issued.email}.</>}
                </p>
              )}
            </div>
            {!pins && !error && <p className="text-sm text-slate-500">Loading</p>}
            {pins && pins.length === 0 && <p className="text-sm text-slate-600">No PINs yet.</p>}
            {pins && pins.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Email</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold">Wrong tries</th>
                      <th className="px-3 py-2 font-semibold">Set</th>
                      <th className="px-3 py-2 font-semibold">Set by</th>
                      <th className="px-3 py-2 font-semibold"><span className="sr-only">Action</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pins.map(p => (
                      <tr key={p.email} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 break-all">{p.email}</td>
                        <td className="px-3 py-2">{ACTIVATION_LABEL[p.status]}</td>
                        <td className="px-3 py-2 tabular-nums">{p.status === 'activated' ? '' : p.failedAttempts}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{new Date(p.createdAt).toLocaleDateString()}</td>
                        <td className="px-3 py-2 break-all">{p.setBy}</td>
                        <td className="px-3 py-1 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openPerson(p.email)}
                            className="min-h-11 px-2 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded"
                          >
                            Open
                          </button>
                          {p.status !== 'activated' && (
                            <button
                              type="button"
                              disabled={pinBusy}
                              onClick={() => void issuePin(p.email)}
                              className="min-h-11 px-2 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded disabled:opacity-60"
                            >
                              {p.status === 'locked' ? 'Unlock with new PIN' : 'New PIN'}
                            </button>
                          )}
                          {p.status !== 'activated' && p.status !== 'none' && (
                            <button
                              type="button"
                              disabled={adminBusy}
                              onClick={() => revokePin(p.email)}
                              className="min-h-11 px-2 text-rose-700 dark:text-rose-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 rounded disabled:opacity-60"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">A PIN works once. Five wrong tries lock it until you set a new one. Only a scrambled copy is stored, so a PIN cannot be looked up later; use Check to test one you wrote down.</p>
          </section>
        )}

        {tab === 'admins' && (
          <section>
            <form
              onSubmit={e => { e.preventDefault(); addNewAdmin(); }}
              className="flex flex-wrap items-end gap-3 mb-4"
              noValidate
            >
              <div className="flex-1 min-w-[16rem]">
                <label htmlFor="admin-add" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Email of the new admin</label>
                <input
                  id="admin-add"
                  type="email"
                  inputMode="email"
                  value={newAdminEmail}
                  onChange={e => setNewAdminEmail(e.target.value)}
                  autoComplete="off"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <button
                type="submit"
                disabled={adminBusy || !newAdminEmail.trim()}
                className="min-h-11 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {adminBusy ? 'Saving' : 'Make admin'}
              </button>
            </form>
            <div aria-live="polite">{notice && <p className="mb-3 text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}</div>
            {!admins && !error && <p className="text-sm text-slate-500">Loading</p>}
            {admins && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Email</th>
                      <th className="px-3 py-2 font-semibold">Added</th>
                      <th className="px-3 py-2 font-semibold">Added by</th>
                      <th className="px-3 py-2 font-semibold"><span className="sr-only">Action</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {admins.map(a => (
                      <tr key={a.email} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 break-all">{a.email}{a.isYou ? ' (you)' : ''}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{new Date(a.addedAt).toLocaleDateString()}</td>
                        <td className="px-3 py-2 break-all">{a.addedBy}</td>
                        <td className="px-3 py-1 text-right">
                          {!a.isYou && (
                            <button
                              type="button"
                              disabled={adminBusy}
                              onClick={() => removeOneAdmin(a.email)}
                              className="min-h-11 px-2 text-rose-700 dark:text-rose-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 rounded disabled:opacity-60"
                            >
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">Admins see every clinic's people and can find patients by name or phone. The person must have signed in once with a confirmed email. You cannot remove yourself. Every change is written to the admin log.</p>
          </section>
        )}

        {dialog && dialog.kind === 'remove' && (
          <TypedConfirmDialog title="Remove this person?" expected={dialog.email} confirmLabel="Remove" busy={adminBusy} onCancel={() => setDialog(null)} onConfirm={confirmDialog}>
            <p><span className="font-semibold">{dialog.email}</span> loses their login, their PIN and their links to every clinic.</p>
            <p>If they sign up again with this email it is a brand-new account, with no clinic, and it needs a new PIN.</p>
            <p>Clinics they owned, and all patient records, stay as they are. Use "Wipe clinic data" to delete a clinic.</p>
            <p className="font-semibold">This cannot be undone.</p>
          </TypedConfirmDialog>
        )}
        {dialog && dialog.kind === 'wipe' && (() => {
          const c = clinics?.find(x => x.code === dialog.code);
          return (
            <TypedConfirmDialog title="Delete this clinic for good?" expected={dialog.code} confirmLabel="Delete everything" busy={adminBusy} onCancel={() => setDialog(null)} onConfirm={confirmDialog}>
              <p>Clinic <span className="font-mono font-semibold">{dialog.code}</span> {dialog.name ? `(${dialog.name})` : ''} will be deleted: {c ? `${c.patients} patients, ${c.visits} visits, ${c.members} people linked` : 'all its patients and visits'}, plus every photo, certificate and message.</p>
              <p>The Google Sheet copy is not touched. People's logins stay; they just lose this clinic.</p>
              <p className="font-semibold text-rose-700 dark:text-rose-400">This cannot be undone. Make sure a recent backup exists.</p>
            </TypedConfirmDialog>
          );
        })()}

        {tab === 'patients' && (
          <section>
            <div className="flex flex-wrap gap-3 mb-3">
              <div className="flex-1 min-w-[16rem]">
                <label htmlFor="admin-find" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Name, PRN, phone, or CLINIC-PRN</label>
                <input
                  id="admin-find"
                  type="search"
                  value={find}
                  onChange={e => setFind(e.target.value)}
                  placeholder="Example: PEACE-0042"
                  className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                />
              </div>
              <div>
                <label htmlFor="admin-find-clinic" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Clinic</label>
                <select
                  id="admin-find-clinic"
                  value={findClinic}
                  onChange={e => setFindClinic(e.target.value)}
                  className="min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                >
                  <option value="">All clinics</option>
                  {(clinics || []).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
            </div>
            <div aria-live="polite">
              {find.trim().length < 2 && <p className="text-sm text-slate-500">Type at least 2 characters. A number up to 6 digits is read as a PRN, 7 or more as a phone number.</p>}
              {finding && <p className="text-sm text-slate-500">Searching</p>}
              {!finding && found && found.length === 0 && <p className="text-sm text-slate-600">No patient matches that.</p>}
            </div>
            {found && found.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">Patient ID</th>
                      <th className="px-3 py-2 font-semibold">Name</th>
                      <th className="px-3 py-2 font-semibold">Phone</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold">Doctors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {found.map(p => (
                      <tr key={`${p.clinicCode}-${p.prn}`} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{fullPrn(p.clinicCode, p.prn)}</td>
                        <td className="px-3 py-2">{p.fullName}</td>
                        <td className="px-3 py-2 tabular-nums">{p.phone}</td>
                        <td className="px-3 py-2">{p.clinicName}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{p.doctors.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">Only name, PRN, phone and clinic are shown. Medical records stay inside the clinic.</p>
          </section>
        )}

        {tab === 'audit' && (
          <>
            {!audit && !error && <p className="text-sm text-slate-500">Loading</p>}
            {audit && audit.length === 0 && <p className="text-sm text-slate-600">Nothing has changed yet.</p>}
            {audit && audit.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="px-3 py-2 font-semibold">When</th>
                      <th className="px-3 py-2 font-semibold">Clinic</th>
                      <th className="px-3 py-2 font-semibold">Table</th>
                      <th className="px-3 py-2 font-semibold">Action</th>
                      <th className="px-3 py-2 font-semibold">Fields changed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.map(l => (
                      <tr key={l.id} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                        <td className="px-3 py-2 font-mono">{l.clinicCode}</td>
                        <td className="px-3 py-2">{l.table}</td>
                        <td className="px-3 py-2">{l.action}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{l.changed.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
