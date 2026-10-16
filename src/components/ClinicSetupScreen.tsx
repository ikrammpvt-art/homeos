import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

const inputClass =
  'w-full h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:border-teal-700';

/**
 * Shown when someone is signed in (usually first Google sign-in, or first sign-in after
 * confirming their email) but does not belong to a clinic yet. Creating the clinic makes them its owner.
 */
export const ClinicSetupScreen: React.FC = () => {
  const { sessionEmail, createClinicForCurrentUser, logout, pendingClinicName, pendingDoctorName } = useAuth();
  const [clinicName, setClinicName] = useState(pendingClinicName);
  const [doctorName, setDoctorName] = useState(pendingDoctorName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!doctorName.trim()) return setError('Enter your name.');
    if (!clinicName.trim()) return setError('Enter your clinic name.');
    setBusy(true);
    try {
      const result = await createClinicForCurrentUser({ clinicName, doctorName });
      if (!result.success) setError(result.message);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <p className="mb-4 text-sm font-semibold text-teal-800 dark:text-teal-400">HomeoOS</p>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Set up your clinic</h1>
          <p className="mt-1 mb-5 text-sm text-slate-600 dark:text-slate-400">
            This account is not part of a clinic yet. Creating one makes you its owner. If you are front desk staff, ask your doctor to add you instead.
          </p>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="setup-name" className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1">Your name</label>
              <input id="setup-name" className={inputClass} value={doctorName} onChange={e => setDoctorName(e.target.value)} autoComplete="name" />
            </div>
            <div>
              <label htmlFor="setup-clinic" className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1">Clinic name</label>
              <input id="setup-clinic" className={inputClass} value={clinicName} onChange={e => setClinicName(e.target.value)} autoComplete="organization" />
            </div>
            {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? 'Creating clinic' : 'Create clinic'}
            </button>
          </form>
          <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
            Signed in as {sessionEmail || 'this account'}.{' '}
            <button type="button" onClick={logout} className="min-h-11 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded">
              Sign out
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};
