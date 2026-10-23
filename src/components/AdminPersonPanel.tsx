import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchAdminPerson, issueAdminPin, revokeAdminPin, setPersonSuspended, addAdmin, removeAdmin, removePerson, wipeClinic,
  AdminPersonDetail,
} from '../services/adminService';
import { TypedConfirmDialog } from './AdminConfirmDialog';

const PIN_LABEL: Record<string, string> = {
  activated: 'Active. They have already used their PIN.',
  pending: 'Waiting for the person to enter their PIN',
  locked: 'Locked after 5 wrong tries',
  none: 'No PIN set',
};
const ROLE_LABEL: Record<string, string> = { owner: 'Owner', doctor: 'Doctor', receptionist: 'Front desk' };

const btnLine = 'min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed';
const btnDanger = 'min-h-11 px-4 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 disabled:opacity-60 disabled:cursor-not-allowed';
const btnMain = 'min-h-11 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed';
const inputCls = 'w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : 'Never');

/**
 * One person, found by email or account ID, with every action in one place: PIN, suspend, admin,
 * remove, and wipe for each clinic they own. Every button calls a server route that checks it again.
 * `onChanged` tells the other tabs to reload their lists.
 */
export const AdminPersonPanel: React.FC<{ query: string; onChanged: () => void }> = ({ query, onChanged }) => {
  const [input, setInput] = useState(query);
  const [person, setPerson] = useState<AdminPersonDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pinValue, setPinValue] = useState('');
  const [issued, setIssued] = useState<{ email: string; pin?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [dialog, setDialog] = useState<null | { kind: 'remove' } | { kind: 'wipe'; code: string; name: string }>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // keep = refresh after an action: leave the result message and a just-made PIN on screen.
  const load = useCallback(async (q: string, keep = false) => {
    const t = q.trim();
    if (!t) return;
    setLoading(true);
    if (!keep) {
      setError('');
      setNotice('');
      setIssued(null);
    }
    try {
      setPerson(await fetchAdminPerson(t));
    } catch (e: any) {
      setPerson(null);
      setError(e.message || 'Could not look this person up.');
    } finally {
      setLoading(false);
    }
  }, []);

  // A row elsewhere in the panel opens this tab with a person already chosen.
  useEffect(() => {
    setInput(query);
    if (query) void load(query);
  }, [query, load]);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const reloadPerson = async () => { if (person) await load(person.userId || person.email, true); };

  // Run one action: show its result, reload this person, tell the other tabs.
  // reload=false is for Remove, after which there is no one left to look up.
  const act = async (work: () => Promise<string | void>, reload = true) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const msg = await work();
      if (msg) setNotice(msg);
      onChanged();
      if (reload) await reloadPerson();
    } catch (e: any) {
      setError(e.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const setPin = () => {
    if (!person) return;
    const email = person.email;
    setIssued(null);
    void act(async () => {
      const pin = await issueAdminPin(email, pinValue.trim() || undefined);
      setIssued({ email, pin });
      setPinValue('');
    });
  };
  const revoke = () => {
    if (!person || !window.confirm(`Revoke the unused PIN for ${person.email}? They will need a new PIN to get in.`)) return;
    void act(async () => { await revokeAdminPin(person.email); setIssued(null); return 'The PIN was revoked.'; });
  };
  const toggleSuspend = () => {
    if (!person) return;
    const suspend = !person.suspended;
    const ask = suspend
      ? `Suspend ${person.email}? They are signed out of clinic data at once and cannot sign in. Nothing is deleted. Turn them back on later and everything returns, with no new PIN.`
      : `Turn ${person.email} back on? They can sign in again and all their records are back. No new PIN is needed.`;
    if (!window.confirm(ask)) return;
    void act(async () => { await setPersonSuspended(person.email, suspend); return suspend ? 'Suspended.' : 'Turned back on.'; });
  };
  const toggleAdmin = () => {
    if (!person) return;
    const make = !person.isAdmin;
    const ask = make
      ? `Make ${person.email} an admin? They can see every clinic's people and find patients by name or phone.`
      : `Remove ${person.email} as an admin? They lose the admin panel at once. Their own login and clinic stay.`;
    if (!window.confirm(ask)) return;
    void act(async () => { if (make) await addAdmin(person.email); else await removeAdmin(person.email); return make ? 'Now an admin.' : 'No longer an admin.'; });
  };
  const confirmDialog = (typed: string) => {
    const d = dialog;
    if (!d || !person) return;
    if (d.kind === 'remove') {
      void act(async () => {
        const r = await removePerson(person.email, typed);
        setDialog(null);
        setPerson(null);
        return `${person.email} was removed.${r.orphanedClinics.length ? ` Clinic ${r.orphanedClinics.join(', ')} now has no owner; its records are untouched.` : ''}`;
      }, false);
    } else {
      void act(async () => {
        const r = await wipeClinic(d.code, typed);
        setDialog(null);
        return `Clinic ${d.code} was deleted: ${r.patients} patients, ${r.visits} visits, ${r.photos} photos.`;
      });
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    });
  };

  const p = person;
  const locked = p?.pin.status === 'locked';
  const pinPending = p?.pin.status === 'pending' || locked;
  const canTouch = Boolean(p && !p.isYou && !p.isAdmin);
  const ownedClinics = (p?.clinics || []).filter(c => c.role === 'owner' && c.code && c.code !== 'PEACE');

  return (
    <section>
      <form onSubmit={e => { e.preventDefault(); void load(input); }} className="flex flex-wrap items-end gap-3 mb-4" noValidate>
        <div className="flex-1 min-w-[16rem]">
          <label htmlFor="person-q" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Email or account ID</label>
          <input id="person-q" value={input} onChange={e => setInput(e.target.value)} autoComplete="off" spellCheck={false} className={inputCls} />
        </div>
        <button type="submit" disabled={loading || !input.trim()} className={btnMain}>{loading ? 'Looking' : 'Look up'}</button>
      </form>

      <div aria-live="polite">
        {error && <p role="alert" className="mb-3 text-sm text-rose-700 dark:text-rose-400">{error}</p>}
        {notice && <p className="mb-3 text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}
      </div>

      {!p && !loading && !error && <p className="text-sm text-slate-600 dark:text-slate-400">Type an email or an account ID. You can also press Open on a row in People, Access PINs or a clinic's people.</p>}

      {p && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-4">
            <h2 className="text-base font-bold tracking-tight break-all">{p.name || p.email}{p.isYou ? ' (you)' : ''}</h2>
            {p.name && <p className="text-sm break-all">{p.email}</p>}
            <dl className="mt-3 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-slate-500">Account ID</dt>
              <dd className="font-mono text-xs break-all self-center">
                {p.userId || 'No account yet'}
                {p.userId && <button type="button" onClick={() => copy(p.userId)} className="ml-2 min-h-11 px-2 font-sans text-sm font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded">{copied ? 'Copied' : 'Copy'}</button>}
              </dd>
              <dt className="text-slate-500">Status</dt>
              <dd>{!p.hasAccount ? 'No account yet. Only a saved PIN exists for this email.' : p.suspended ? 'Suspended. Records are kept.' : p.isAdmin ? 'Admin. No PIN needed.' : p.pin.status === 'activated' ? 'Allowed in' : 'Not let in yet. They need their PIN first.'}</dd>
              {p.hasAccount && <>
                <dt className="text-slate-500">Email confirmed</dt>
                <dd>{p.emailConfirmed ? 'Yes' : 'No'}</dd>
                <dt className="text-slate-500">Created</dt>
                <dd>{when(p.createdAt)}</dd>
                <dt className="text-slate-500">Last sign-in</dt>
                <dd>{when(p.lastSignInAt)}</dd>
              </>}
              <dt className="text-slate-500">Clinics</dt>
              <dd>
                {p.clinics.length === 0 ? 'None' : (
                  <ul>
                    {p.clinics.map(c => (
                      <li key={c.code}><span className="font-mono">{c.code}</span> {c.name} <span className="text-slate-500">({ROLE_LABEL[c.role] || c.role})</span></li>
                    ))}
                  </ul>
                )}
              </dd>
            </dl>
          </div>

          {!p.isAdmin && (
            <div className="p-4">
              <h3 className="text-sm font-semibold">Activation PIN</h3>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{PIN_LABEL[p.pin.status]}{pinPending && p.pin.failedAttempts > 0 ? ` (${p.pin.failedAttempts} wrong tries)` : ''}</p>
              {p.pin.status === 'activated' ? (
                <p className="mt-1 text-xs text-slate-500">A PIN works once. Signing in on a new phone or computer needs no PIN.</p>
              ) : (
                <>
                  <form onSubmit={e => { e.preventDefault(); setPin(); }} className="mt-3 flex flex-wrap items-end gap-3" noValidate>
                    <div>
                      <label htmlFor="person-pin" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">PIN (optional)</label>
                      <input
                        id="person-pin"
                        inputMode="numeric"
                        maxLength={6}
                        value={pinValue}
                        onChange={e => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Made for you"
                        autoComplete="off"
                        className="w-36 min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                      />
                    </div>
                    <button type="submit" disabled={busy || !p.email || (pinValue !== '' && pinValue.length !== 6)} className={btnMain}>
                      {locked ? 'Unlock with new PIN' : pinPending ? 'New PIN' : 'Set PIN'}
                    </button>
                    {pinPending && <button type="button" disabled={busy} onClick={revoke} className={btnDanger}>Revoke PIN</button>}
                  </form>
                  {issued && (
                    <p className="mt-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-sm text-emerald-900 dark:text-emerald-200">
                      {issued.pin
                        ? <>PIN for {issued.email}: <span className="font-mono font-bold tracking-widest">{issued.pin}</span>. It is shown only now. Give it to them in private.{' '}
                          <button type="button" onClick={() => copy(issued.pin || '')} className="min-h-11 px-2 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded">{copied ? 'Copied' : 'Copy'}</button></>
                        : <>PIN saved for {issued.email}.</>}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {p.hasAccount && (
            <div className="p-4">
              <h3 className="text-sm font-semibold">Access</h3>
              {p.isYou && <p className="mt-1 text-xs text-slate-500">You cannot suspend, remove or change your own admin access. Ask another admin.</p>}
              <div className="mt-3 flex flex-wrap gap-3">
                {canTouch && <button type="button" disabled={busy} onClick={toggleSuspend} className={p.suspended ? btnLine : btnDanger}>{p.suspended ? 'Turn back on' : 'Suspend'}</button>}
                {!p.isYou && (!p.isAdmin ? p.emailConfirmed : true) && !p.suspended && <button type="button" disabled={busy} onClick={toggleAdmin} className={btnLine}>{p.isAdmin ? 'Remove admin' : 'Make admin'}</button>}
                {canTouch && <button type="button" disabled={busy} onClick={() => setDialog({ kind: 'remove' })} className={btnDanger}>Remove person</button>}
                {ownedClinics.map(c => (
                  <button key={c.code} type="button" disabled={busy} onClick={() => setDialog({ kind: 'wipe', code: c.code, name: c.name })} className={`${btnDanger} font-bold`}>Wipe clinic {c.code}</button>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">Suspend turns access off and keeps every record. Remove deletes the login and PIN only. Wipe deletes a clinic for good. Every change is written to the admin log.</p>
            </div>
          )}
        </div>
      )}

      {dialog?.kind === 'remove' && p && (
        <TypedConfirmDialog title="Remove this person?" expected={p.email} confirmLabel="Remove" busy={busy} onCancel={() => setDialog(null)} onConfirm={confirmDialog}>
          <p><span className="font-semibold">{p.email}</span> loses their login, their PIN and their links to every clinic.</p>
          <p>If they sign up again with this email it is a brand-new account, with no clinic, and it needs a new PIN.</p>
          <p>Clinics they owned, and all patient records, stay as they are. Use "Wipe clinic" to delete a clinic.</p>
          <p className="font-semibold">This cannot be undone.</p>
        </TypedConfirmDialog>
      )}
      {dialog?.kind === 'wipe' && (
        <TypedConfirmDialog title="Delete this clinic for good?" expected={dialog.code} confirmLabel="Delete everything" busy={busy} onCancel={() => setDialog(null)} onConfirm={confirmDialog}>
          <p>Clinic <span className="font-mono font-semibold">{dialog.code}</span> {dialog.name ? `(${dialog.name})` : ''} will be deleted with all its patients, visits, photos, certificates and messages.</p>
          <p>The Google Sheet copy is not touched. People's logins stay; they just lose this clinic.</p>
          <p className="font-semibold text-rose-700 dark:text-rose-400">This cannot be undone. Make sure a recent backup exists.</p>
        </TypedConfirmDialog>
      )}
    </section>
  );
};
