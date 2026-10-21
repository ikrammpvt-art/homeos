import React from 'react';
import { useAuth } from '../context/AuthContext';

/**
 * Shown to someone an administrator has suspended. Nothing is deleted when a person is suspended; the
 * database simply refuses their data until an administrator turns them back on.
 */
export const SuspendedScreen: React.FC = () => {
  const { sessionEmail, logout } = useAuth();
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <p className="mb-4 text-sm font-semibold text-teal-800 dark:text-teal-400">HomeoOS</p>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8" role="alert">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Your account is suspended</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Access for {sessionEmail || 'this account'} has been turned off. Your records are untouched. Please contact your administrator to get back in.
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-6 w-full h-11 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
};
