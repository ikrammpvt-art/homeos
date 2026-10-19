import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

const inputClass =
  'w-full h-12 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xl tracking-[0.4em] text-center tabular-nums text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:border-teal-700';

/**
 * Shown after sign-in to anyone who has not entered their one-time PIN yet. The PIN is set by a
 * platform administrator (or, for staff, the clinic owner). The server checks it; five wrong tries lock it.
 */
export const ActivationScreen: React.FC = () => {
  const { sessionEmail, activateWithPin, logout } = useAuth();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(pin)) return setError('Enter the 6-digit PIN.');
    setBusy(true);
    const result = await activateWithPin(pin);
    setBusy(false);
    if (result.success) return;
    setPin('');
    if (result.locked) setLocked(true);
    const left = result.attemptsLeft !== undefined && !result.locked ? ` ${result.attemptsLeft} ${result.attemptsLeft === 1 ? 'try' : 'tries'} left.` : '';
    setError(`${result.message}${left}`);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <p className="mb-4 text-sm font-semibold text-teal-800 dark:text-teal-400">HomeoOS</p>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Enter your PIN</h1>
          <p className="mt-1 mb-5 text-sm text-slate-600 dark:text-slate-400">
            Your administrator gave you a 6-digit PIN for {sessionEmail || 'this account'}. You enter it once. If you do not have one, ask them for it.
          </p>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="activation-pin" className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1">PIN</label>
              <input
                id="activation-pin"
                className={inputClass}
                value={pin}
                onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                disabled={locked}
                aria-describedby={error ? 'activation-error' : undefined}
              />
            </div>
            {error && <p id="activation-error" role="alert" className="text-sm text-rose-700 dark:text-rose-400">{error}</p>}
            <button
              type="submit"
              disabled={busy || locked}
              className="w-full h-11 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? 'Checking' : 'Continue'}
            </button>
          </form>
          <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
            <button type="button" onClick={logout} className="min-h-11 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded">
              Sign out
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};
