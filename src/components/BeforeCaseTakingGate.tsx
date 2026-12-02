import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ClipboardList } from 'lucide-react';
import { formatFullName } from '../utils/names';
import { CASE_BEFORE_TAKING_MAX, caseBeforeTakingProblem } from '../utils/vitals';
import type { OpdVisit, Patient } from '../types';

interface Props {
  visit: OpdVisit;
  patient: Patient;
  /** Go back to the OPD vitals screen instead of writing the note here. */
  onBack: () => void;
  /** Called only with a valid note. The parent saves it on the visit. */
  onSave: (note: string) => void;
}

/**
 * The last gate before case taking. It is shown only when a visit reaches the consultation
 * screen without a "Before Case Taking" note (for example, the doctor pressed Consult in the
 * queue before the front desk recorded one). The case paper itself is not rendered until the
 * note is written, so no route can quietly skip it.
 */
export const BeforeCaseTakingGate: React.FC<Props> = ({ visit, patient, onBack, onSave }) => {
  const [note, setNote] = useState(visit.vitals.caseBeforeTaking || '');
  const [error, setError] = useState('');
  const noteRef = useRef<HTMLTextAreaElement | null>(null);

  // A different patient or visit starts with that visit's own note, never the previous draft.
  useEffect(() => {
    setNote(visit.vitals.caseBeforeTaking || '');
    setError('');
  }, [visit.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => {
    const problem = caseBeforeTakingProblem(note);
    if (problem) {
      setError(problem);
      noteRef.current?.focus();
      return;
    }
    onSave(note.trim());
  };

  const name = formatFullName({ title: patient.title, firstName: patient.firstName, middleName: patient.middleName, surname: patient.surname });

  return (
    <div className="app-page">
      <section
        aria-labelledby="before-case-taking-gate-title"
        className="mx-auto w-full max-w-2xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-start gap-3">
          <ClipboardList className="w-5 h-5 mt-0.5 text-teal-800 dark:text-teal-400 shrink-0" aria-hidden="true" />
          <div>
            <h1 id="before-case-taking-gate-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Before Case Taking
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Write what you noticed before the consultation. This note is saved with the visit and shown on the case paper.
            </p>
          </div>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{name || 'Patient'}</span>
            <span aria-hidden="true">•</span>
            <span className="font-mono">PRN {visit.prn}</span>
            <span aria-hidden="true">•</span>
            <span>Visit #{visit.visitNo}</span>
            <span aria-hidden="true">•</span>
            <span>{visit.date}</span>
          </div>

          <div>
            <label htmlFor="before-case-taking-gate-note" className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
              Observation before case taking <span aria-hidden="true" className="text-rose-600">*</span>
            </label>
            <textarea
              id="before-case-taking-gate-note"
              ref={noteRef}
              rows={5}
              maxLength={CASE_BEFORE_TAKING_MAX}
              value={note}
              onChange={e => { setNote(e.target.value); if (error) setError(''); }}
              placeholder="Enter observation before case taking..."
              aria-required="true"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'before-case-taking-gate-error' : undefined}
              className={`w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm rounded-lg border outline-hidden transition-colors resize-y ${error
                ? 'border-rose-600 dark:border-rose-500 ring-1 ring-rose-600/50'
                : 'border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 focus:ring-2 focus:ring-teal-700/15'}`}
            />
            {error && (
              <p id="before-case-taking-gate-error" role="alert" className="mt-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                {error}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              At least 3 letters. It is saved with this OPD visit, not with the patient.
            </p>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onBack}
              className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to OPD vitals</span>
            </button>

            <button
              type="button"
              onClick={submit}
              className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <span>Start Case Taking</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
