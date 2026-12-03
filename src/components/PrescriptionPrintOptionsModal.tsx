import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, ListChecks, Printer, X } from 'lucide-react';
import type { OpdVisit } from '../types';
import { useDialogFocus } from '../hooks/useDialogFocus';
import {
  PRINT_SECTIONS,
  allSelected,
  noneSelected,
  printSectionHasData,
  selectedCount,
  type PrintSectionKey,
  type PrintSelection,
} from '../utils/printSections';

interface Props {
  visit: OpdVisit;
  initialSelection: PrintSelection;
  onClose: () => void;
  onPreview: (selection: PrintSelection) => void;
  onPrint: (selection: PrintSelection) => void;
}

/**
 * The checkboxes shown when the doctor clicks Print A4. It only prepares a selection: the A4 sheet
 * behind it does not change until Preview or Print is pressed.
 */
export const PrescriptionPrintOptionsModal: React.FC<Props> = ({
  visit,
  initialSelection,
  onClose,
  onPreview,
  onPrint,
}) => {
  const [draft, setDraft] = useState<PrintSelection>(() => ({ ...initialSelection }));
  const dialogRef = useDialogFocus<HTMLDivElement>(true, onClose);
  const count = selectedCount(draft);

  const setEverySection = (checked: boolean) => {
    setDraft(Object.fromEntries(PRINT_SECTIONS.map(({ key }) => [key, checked])) as PrintSelection);
  };
  const toggle = (key: PrintSectionKey) => {
    setDraft(current => ({ ...current, [key]: !current[key] }));
  };

  return createPortal(
    <div
      className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs animate-modal-backdrop sm:p-6"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-options-title"
        tabIndex={-1}
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-modal-dialog"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-800">
              <ListChecks className="h-4 w-4 text-teal-300" />
            </div>
            <div className="min-w-0">
              <h2 id="print-options-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Customised Print
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Doctor, clinic and patient details always print. Choose the rest.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print options"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {count} of {PRINT_SECTIONS.length} selected
            </p>
            <div className="flex items-center gap-2 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setEverySection(true)}
                disabled={allSelected(draft)}
                className="inline-flex min-h-8 items-center rounded px-1 text-teal-800 transition-colors hover:text-teal-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:cursor-default disabled:opacity-40 dark:text-teal-300 dark:hover:text-teal-100"
              >
                Select All
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                onClick={() => setEverySection(false)}
                disabled={noneSelected(draft)}
                className="inline-flex min-h-8 items-center rounded px-1 text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:cursor-default disabled:opacity-40 dark:text-slate-400 dark:hover:text-slate-100"
              >
                Deselect All
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PRINT_SECTIONS.map(({ key, label }) => {
              const available = printSectionHasData(visit, key);
              const checked = draft[key];
              return (
                <label
                  key={key}
                  htmlFor={`print-section-${key}`}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
                    checked
                      ? 'border-teal-600/50 bg-teal-50/60 dark:border-teal-400/40 dark:bg-teal-950/20'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600'
                  }`}
                >
                  <input
                    id={`print-section-${key}`}
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(key)}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-teal-700 dark:accent-teal-400"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold leading-snug text-slate-900 dark:text-slate-100">
                      {label}
                    </span>
                    {!available ? (
                      <span className="mt-0.5 block text-[10px] leading-snug text-slate-400 dark:text-slate-500">
                        {key === 'dietAdvice' ? 'No saved data yet' : 'No saved data'}
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>

          {noneSelected(draft) ? (
            <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
              Only the doctor, clinic and patient details will print.
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={() => onPreview(draft)}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Eye className="h-4 w-4" />
            Preview
          </button>
          <button
            type="button"
            onClick={() => onPrint(draft)}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Printer className="h-4 w-4" />
            Print A4
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
