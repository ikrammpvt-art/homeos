import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePracticeProfile } from '../context/PracticeProfileContext';
import { PracticeProfileFields, ProfileField } from './profile/PracticeProfileFields';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { PracticeProfileValues, profileFallbackName, valuesFromProfiles } from '../utils/practiceProfile';

/** Edit the doctor and clinic details after the first setup. Opened from the account menu. */
export const ProfileSettingsModal: React.FC = () => {
  const { user } = useAuth();
  const { doctor, clinic, canEditClinic, loading, tablesReady, loadError, saveProfile, closeSettings } =
    usePracticeProfile();
  const [values, setValues] = useState<PracticeProfileValues>(() =>
    valuesFromProfiles(doctor, clinic, profileFallbackName(user?.name), user?.clinicName || '')
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const dialogRef = useDialogFocus<HTMLDivElement>(true, closeSettings);

  // The saved details may still be arriving when the modal opens; fill the boxes once they do.
  useEffect(() => {
    if (!loading) setValues(valuesFromProfiles(doctor, clinic, profileFallbackName(user?.name), user?.clinicName || ''));
    // Only a finished read should replace what is on screen, never a keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const change = (field: ProfileField, value: string) => {
    setValues(current => ({ ...current, [field]: value }));
    setError('');
    setNotice('');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await saveProfile(values);
      if (result.success) setNotice(result.message);
      else setError(result.message);
    } catch {
      setError('Could not reach the database. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 backdrop-blur-xs p-4 animate-modal-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-settings-title"
        tabIndex={-1}
        className="my-6 w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-modal-dialog"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 id="profile-settings-title" className="text-base font-bold text-slate-900 dark:text-white">
              Profile and clinic
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Used at the top of every prescription.</p>
          </div>
          <button
            type="button"
            onClick={closeSettings}
            aria-label="Close profile and clinic"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="px-5 py-5">
          {!tablesReady && (
            <p role="status" className="mb-5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              The profile database update is not installed yet. These details cannot be saved until the
              administrator applies it.
            </p>
          )}
          {loadError && (
            <p role="alert" className="mb-5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
              {loadError}
            </p>
          )}
          {loading && (
            <p role="status" className="mb-5 text-sm text-slate-600 dark:text-slate-400">
              Loading the saved details…
            </p>
          )}

          <PracticeProfileFields
            values={values}
            onChange={change}
            canEditClinic={canEditClinic}
            idPrefix="profile-settings"
            disabled={busy || loading || !tablesReady}
          />

          {error && (
            <p role="alert" className="mt-4 text-sm text-rose-700 dark:text-rose-400">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="mt-4 text-sm font-medium text-emerald-800 dark:text-emerald-300">
              {notice}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={closeSettings}
              className="min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={busy || loading || !tablesReady}
              className="min-h-11 px-5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700"
            >
              {busy ? 'Saving' : 'Save details'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
