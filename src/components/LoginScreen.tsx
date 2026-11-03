import React from 'react';
import { AuthPanel } from './AuthPanel';
import { isSupabaseConfigured } from '../services/supabaseClient';

/** Full-page sign-in shown when nobody is signed in. */
export const LoginScreen: React.FC = () => (
  <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-10">
    <div className="w-full max-w-md">
      <p className="mb-4 text-sm font-semibold text-teal-800 dark:text-teal-400">HomeoOS</p>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
        {isSupabaseConfigured ? (
          <AuthPanel />
        ) : (
          <div role="alert">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Sign-in is not set up</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              This copy of the app has no Supabase settings. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the .env file and restart.
            </p>
          </div>
        )}
      </div>
      <nav aria-label="About HomeoOS and policies" className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm text-teal-800 dark:text-teal-300">
        <a className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4" href="/home/">HomeOS home</a>
        <a className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4" href="/about/">About HomeoOS</a>
        <a className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4" href="/privacy-policy/">Privacy policy</a>
        <a className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4" href="/terms/">Terms of service</a>
      </nav>
    </div>
  </div>
);
