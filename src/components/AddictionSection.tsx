import React from 'react';
import type { AddictionHistory } from '../types';
import { ADDICTION_TYPES, ODPF_FIELDS, emptyAddictions, setAddictionField, setNoAddiction } from '../utils/addictions';
import type { AddictionField, AddictionType } from '../utils/addictions';

interface Props {
  value?: AddictionHistory;
  onChange: (next: AddictionHistory) => void;
}

const INPUT =
  'w-full p-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 outline-hidden';

/**
 * Smoking, alcohol and other substances, each with its own ODPF boxes. Every keystroke goes straight
 * to the visit through onChange, so it uses the same auto-save as the rest of the case paper.
 */
export const AddictionSection: React.FC<Props> = ({ value, onChange }) => {
  const addictions = value || emptyAddictions();

  const toggleNoAddiction = (checked: boolean) => onChange(setNoAddiction(addictions, checked));

  const updateEntry = (type: AddictionType, field: AddictionField, text: string) =>
    onChange(setAddictionField(addictions, type, field, text));

  return (
    <section
      aria-labelledby="addiction-title"
      className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 id="addiction-title" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Addiction
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Smoking, alcohol and other substances. Fill onset, duration, progress and frequency.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={!!addictions.noAddiction}
            onChange={e => toggleNoAddiction(e.target.checked)}
            className="w-4 h-4 accent-slate-900 dark:accent-slate-100 cursor-pointer"
          />
          No Addiction
        </label>
      </div>

      {addictions.noAddiction ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Marked no addiction for this visit. Anything entered earlier is kept and comes back if you
          untick this.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {ADDICTION_TYPES.map(type => {
            const entry = addictions[type.key] || {};
            return (
              <div
                key={type.key}
                className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-2"
              >
                <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300">{type.label}</h5>
                {ODPF_FIELDS.map(field => {
                  const id = `addiction-${type.key}-${field.key}`;
                  return (
                    <div key={field.key} className="space-y-1">
                      <label
                        htmlFor={id}
                        className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                      >
                        {field.label}
                      </label>
                      <input
                        id={id}
                        type="text"
                        value={entry[field.key] || ''}
                        onChange={e => updateEntry(type.key, field.key, e.target.value)}
                        className={INPUT}
                      />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
