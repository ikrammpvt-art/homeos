import React, { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { listStaff, addStaff, removeStaff, resetStaffPin, StaffMember } from '../services/staffService';

interface StaffAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const inputClass =
  'w-full h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:border-teal-700';
const labelClass = 'block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1';

const ROLE_LABEL: Record<string, string> = { owner: 'Owner', doctor: 'Doctor', receptionist: 'Front desk' };
const ACTIVATION_LABEL: Record<string, string> = { activated: 'Active', pending: 'Waiting for PIN', locked: 'Locked', none: '' };

/** The clinic owner adds and removes staff logins for their own clinic. */
export const StaffAccessModal: React.FC<StaffAccessModalProps> = ({ isOpen, onClose }) => {
  const { user } = useAuth();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'receptionist' | 'doctor'>('receptionist');
  const [pin, setPin] = useState('');
  const [shownPin, setShownPin] = useState<{ who: string; pin: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setStaff(await listStaff());
    } catch (e: any) {
      setLoadError(e.message || 'Could not load staff.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) refresh();
  }, [isOpen, refresh]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setShownPin(null);
    if (!email.trim()) return setError('Enter their email address.');
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (pin && !/^\d{6}$/.test(pin)) return setError('The PIN must be exactly 6 digits, or leave it empty.');
    setBusy(true);
    try {
      const added = await addStaff({ email, password, name, role, pin: pin || undefined });
      setNotice(`${added.staff.email} can sign in with the password, then must enter the PIN once. Share both with them in person.`);
      if (added.pin) setShownPin({ who: added.staff.email, pin: added.pin });
      setName('');
      setEmail('');
      setPassword('');
      setPin('');
      await refresh();
    } catch (err: any) {
      setError(err.message || 'Could not add this person.');
    } finally {
      setBusy(false);
    }
  };

  const newPin = async (member: StaffMember) => {
    setError('');
    setNotice('');
    setShownPin(null);
    try {
      const made = await resetStaffPin(member.userId);
      if (made) setShownPin({ who: member.email, pin: made });
      await refresh();
    } catch (err: any) {
      setError(err.message || 'Could not set the PIN.');
    }
  };

  const remove = async (member: StaffMember) => {
    if (!window.confirm(`Remove ${member.email || 'this person'} from ${user?.clinicName || 'your clinic'}? They will no longer be able to open its records.`)) return;
    setError('');
    setNotice('');
    try {
      await removeStaff(member.userId);
      await refresh();
    } catch (err: any) {
      setError(err.message || 'Could not remove this person.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40" role="dialog" aria-modal="true" aria-labelledby="staff-title">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="staff-title" className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">Staff accounts</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {user?.clinicName || 'Your clinic'}{user?.clinicCode ? ` (${user.clinicCode})` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 min-w-11 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
          >
            Close
          </button>
        </div>

        <div className="p-5 space-y-6">
          <section aria-labelledby="staff-list-title">
            <h3 id="staff-list-title" className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">People with access</h3>
            {loading && <p className="text-sm text-slate-500">Loading</p>}
            {loadError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{loadError}</p>}
            {shownPin && (
              <p role="status" className="mb-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-sm text-emerald-900 dark:text-emerald-200">
                PIN for {shownPin.who}: <span className="font-mono font-bold tracking-widest">{shownPin.pin}</span>. It is shown only now.
              </p>
            )}
            {!loading && !loadError && (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {staff.map(m => (
                  <li key={m.userId} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-900 dark:text-slate-100 truncate">{m.name || m.email}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {m.name ? `${m.email} · ` : ''}{ROLE_LABEL[m.role] || m.role}
                        {m.role !== 'owner' && m.activation && ACTIVATION_LABEL[m.activation] ? ` · ${ACTIVATION_LABEL[m.activation]}` : ''}
                      </p>
                    </div>
                    {m.role !== 'owner' && m.activation !== 'activated' && (
                      <button
                        type="button"
                        onClick={() => newPin(m)}
                        className="min-h-11 px-2 text-sm font-medium text-teal-700 dark:text-teal-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded"
                      >
                        {m.activation === 'locked' ? 'Unlock' : 'New PIN'}
                      </button>
                    )}
                    {m.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={() => remove(m)}
                        className="min-h-11 px-2 text-sm font-medium text-rose-700 dark:text-rose-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 rounded"
                      >
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="staff-add-title">
            <h3 id="staff-add-title" className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Add a person</h3>
            <form onSubmit={submit} className="space-y-4" noValidate>
              <div>
                <label htmlFor="staff-name" className={labelClass}>Name</label>
                <input id="staff-name" className={inputClass} value={name} onChange={e => setName(e.target.value)} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="staff-email" className={labelClass}>Email</label>
                <input id="staff-email" type="email" inputMode="email" className={inputClass} value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="staff-password" className={labelClass}>Starting password</label>
                <input id="staff-password" type="text" className={inputClass} value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" />
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">At least 8 characters. They can change it after signing in.</p>
              </div>
              <div>
                <label htmlFor="staff-pin" className={labelClass}>Activation PIN (optional)</label>
                <input id="staff-pin" inputMode="numeric" maxLength={6} className={inputClass} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="off" placeholder="Made for you if empty" />
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">6 digits. They enter it once after their first sign-in. Five wrong tries lock it.</p>
              </div>
              <div>
                <label htmlFor="staff-role" className={labelClass}>Role</label>
                <select id="staff-role" className={inputClass} value={role} onChange={e => setRole(e.target.value as 'receptionist' | 'doctor')}>
                  <option value="receptionist">Front desk (patients and OPD queue only)</option>
                  <option value="doctor">Doctor (full clinical access)</option>
                </select>
              </div>
              {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
              {notice && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {busy ? 'Adding' : 'Add this person'}
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
};
