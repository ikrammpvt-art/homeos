import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { usePracticeProfile } from '../context/PracticeProfileContext';
import { PracticeProfileFields, ProfileField } from './profile/PracticeProfileFields';
import { PracticeProfileValues, profileFallbackName, valuesFromProfiles } from '../utils/practiceProfile';

/**
 * Shown once to a doctor whose profile is still missing the details a prescription needs.
 * Owners fill the clinic block as well; other doctors see it read-only because the owner manages it.
 */
export const ProfileSetupScreen: React.FC = () => {
  const { user, sessionEmail, logout } = useAuth();
  const { doctor, clinic, canEditClinic, tablesReady, loadError, saveProfile } = usePracticeProfile();
  const [values, setValues] = useState<PracticeProfileValues>(() =>
    valuesFromProfiles(doctor, clinic, profileFallbackName(user?.name), user?.clinicName || '')
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const change = (field: ProfileField, value: string) => {
    setValues(current => ({ ...current, [field]: value }));
    setError('');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await saveProfile(values);
      if (!result.success) setError(result.message);
    } catch {
      setError('Could not reach the database. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl">
        <p className="mb-4 text-sm font-semibold text-teal-800 dark:text-teal-400">HomeoOS</p>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Finish your doctor profile
          </h1>
          <p className="mt-1 mb-5 text-sm text-slate-600 dark:text-slate-400">
            These details print on every prescription, so you type them once here. You can change them later from
            the account menu under Profile and clinic.
          </p>

          {!tablesReady && (
            <p role="status" className="mb-5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              The profile database update is not installed yet. You can keep using the app; nothing you type here
              can be saved until the administrator applies it.
            </p>
          )}
          {loadError && (
            <p role="alert" className="mb-5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
              {loadError}
            </p>
          )}

          <form onSubmit={submit} noValidate>
            <PracticeProfileFields
              values={values}
              onChange={change}
              canEditClinic={canEditClinic}
              idPrefix="profile-setup"
              disabled={busy || !tablesReady}
            />

            <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
              <span aria-hidden="true">*</span> A printed prescription cannot go without these.
            </p>

            {error && (
              <p role="alert" className="mt-4 text-sm text-rose-700 dark:text-rose-400">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !tablesReady}
              className="mt-5 w-full h-11 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? 'Saving your details' : 'Save and continue'}
            </button>
          </form>

          <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
            Signed in as {sessionEmail || 'this account'}.{' '}
            <button
              type="button"
              onClick={logout}
              className="min-h-11 text-teal-700 dark:text-teal-400 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 rounded"
            >
              Sign out
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};
