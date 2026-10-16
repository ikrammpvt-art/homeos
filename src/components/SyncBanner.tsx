import React from 'react';
import { useClinic } from '../context/ClinicContext';

/** Shows only when records are loading or could not be loaded or saved. Silent when all is saved. */
export const SyncBanner: React.FC = () => {
  const { syncStatus, syncError, isServerLoaded, retrySync } = useClinic();

  if (syncStatus === 'loading') {
    return (
      <div role="status" className="no-print px-4 py-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        Loading your clinic records
      </div>
    );
  }

  if (syncStatus !== 'error') return null;

  return (
    <div role="alert" className="no-print flex flex-wrap items-center gap-3 px-4 py-2 text-sm text-amber-900 dark:text-amber-100 bg-amber-50 dark:bg-amber-950 border-b border-amber-200 dark:border-amber-800">
      <span className="flex-1 min-w-[16rem]">
        {isServerLoaded
          ? 'Your latest changes are not saved yet. We keep trying. Keep this tab open until this message goes away.'
          : 'Your clinic records did not load, so nothing is shown.'}
        {syncError ? ` (${syncError})` : ''}
      </span>
      <button
        type="button"
        onClick={retrySync}
        className="min-h-[44px] px-4 rounded-lg bg-amber-800 text-white font-medium hover:bg-amber-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2"
      >
        {isServerLoaded ? 'Save now' : 'Load records again'}
      </button>
    </div>
  );
};
