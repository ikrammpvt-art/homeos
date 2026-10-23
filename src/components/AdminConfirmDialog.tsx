import React, { useEffect, useState } from 'react';

/** A confirmation that only enables its button once the exact text has been typed. */
export const TypedConfirmDialog: React.FC<{
  title: string;
  children: React.ReactNode;
  expected: string;
  confirmLabel: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (typed: string) => void;
}> = ({ title, children, expected, confirmLabel, busy, onCancel, onConfirm }) => {
  const [typed, setTyped] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  const matches = typed.trim().toLowerCase() === expected.toLowerCase();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60" role="dialog" aria-modal="true" aria-labelledby="typed-confirm-title">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5">
        <h2 id="typed-confirm-title" className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">{title}</h2>
        <div className="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300">{children}</div>
        <form onSubmit={e => { e.preventDefault(); if (matches && !busy) onConfirm(typed.trim()); }} className="mt-4" noValidate>
          <label htmlFor="typed-confirm-input" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            Type <span className="font-mono">{expected}</span> to confirm
          </label>
          <input
            id="typed-confirm-input"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            autoComplete="off"
            autoFocus
            className="w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">Cancel</button>
            <button
              type="submit"
              disabled={!matches || busy}
              className="min-h-11 px-4 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-rose-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {busy ? 'Working' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
