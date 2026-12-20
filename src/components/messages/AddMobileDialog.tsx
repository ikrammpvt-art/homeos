import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Patient } from '../../types';
import { formatFullName } from '../../utils/names';
import { whatsAppPhone } from '../../utils/messages';
import { useDialogFocus } from '../../hooks/useDialogFocus';

interface AddMobileDialogProps {
  patient: Patient;
  onSave: (tenDigitMobile: string) => Promise<void> | void;
  onClose: () => void;
}

const fieldClass =
  'w-full min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700';

const primaryButton =
  'min-h-11 px-5 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer';

const quietButton =
  'min-h-11 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer';

/** Adds or corrects the mobile number on a patient record before opening WhatsApp. */
export const AddMobileDialog: React.FC<AddMobileDialogProps> = ({ patient, onSave, onClose }) => {
  const [phone, setPhone] = useState(patient.phone || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  const patientName = formatFullName(patient, { withTitle: false });

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const requestClose = () => {
    if (!busy) onClose();
  };
  const dialogRef = useDialogFocus<HTMLDivElement>(true, requestClose);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    const full = whatsAppPhone(phone);
    if (!full) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9.');
      return;
    }
    const tenDigit = full.slice(-10);
    setBusy(true);
    try {
      await onSave(tenDigit);
    } catch (err) {
      if (aliveRef.current) {
        setError(err instanceof Error && err.message ? err.message : 'Could not save this mobile number.');
      }
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-xs p-4 animate-modal-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-mobile-title"
        tabIndex={-1}
        className="my-8 w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-modal-dialog"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id="add-mobile-title" className="text-base font-semibold text-slate-900 dark:text-white">
              Add mobile number
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 break-words">
              {patientName || 'Patient'}{patient.prn ? ` · PRN ${patient.prn}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label="Close add mobile number"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="space-y-4 px-5 py-5">
          <div>
            <label htmlFor="add-mobile-phone" className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">
              Mobile number
            </label>
            <input
              id="add-mobile-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={18}
              value={phone}
              onChange={event => {
                setPhone(event.target.value);
                setError('');
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'add-mobile-help add-mobile-error' : 'add-mobile-help'}
              className={fieldClass}
              placeholder="98765 43210"
            />
            <p id="add-mobile-help" className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              10-digit Indian mobile number, or with +91 country code. Saving updates the phone number in this patient's record.
            </p>
            {error && (
              <p id="add-mobile-error" role="alert" className="mt-1.5 text-sm text-rose-700 dark:text-rose-300">
                {error}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button type="button" onClick={requestClose} disabled={busy} className={quietButton}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy ? 'Saving' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
