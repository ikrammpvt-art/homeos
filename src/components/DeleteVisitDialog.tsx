import React, { useEffect, useState } from 'react';
import { TypedConfirmDialog } from './AdminConfirmDialog';

interface Props {
  patientName: string;
  token: string;
  prn: string;
  /** True when the doctor has written something in the visit: then the word DELETE must be typed. */
  hasContent: boolean;
  onCancel: () => void;
  /** Deletes the visit; rejects with a readable message when it cannot. */
  onConfirm: () => Promise<void>;
}

/** Asks before a visit is erased for good. Closes itself when the delete worked. */
export const DeleteVisitDialog: React.FC<Props> = ({ patientName, token, prn, hasContent, onCancel, onConfirm }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this visit.');
      setBusy(false);
    }
  };

  const details = (
    <>
      <p>
        <strong className="text-slate-900 dark:text-slate-100">{patientName}</strong>
        <span className="font-mono text-xs text-slate-500 dark:text-slate-400"> {token} · PRN {prn}</span>
      </p>
      <p>
        This erases the visit for good: its case notes, remedy and fee, and its row in the clinic's Google Sheet.
        The patient and their PRN stay. This cannot be undone.
      </p>
      {error && <p role="alert" className="font-semibold text-rose-700 dark:text-rose-400">{error}</p>}
    </>
  );

  if (hasContent) {
    return (
      <TypedConfirmDialog
        title="Delete this visit?"
        expected="DELETE"
        confirmLabel="Delete visit"
        busy={busy}
        onCancel={onCancel}
        onConfirm={() => void run()}
      >
        {details}
      </TypedConfirmDialog>
    );
  }

  return <PlainConfirm busy={busy} onCancel={onCancel} onConfirm={() => void run()}>{details}</PlainConfirm>;
};

const PlainConfirm: React.FC<{
  busy: boolean;
  children: React.ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ busy, children, onCancel, onConfirm }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60" role="dialog" aria-modal="true" aria-labelledby="delete-visit-title">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5">
        <h2 id="delete-visit-title" className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">Delete this visit?</h2>
        <div className="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300">{children}</div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} autoFocus className="min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">Cancel</button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="min-h-11 px-4 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-rose-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? 'Deleting' : 'Delete visit'}
          </button>
        </div>
      </div>
    </div>
  );
};
