import React, { useId, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { MenstrualHistory } from '../types';
import {
  BLEEDING_OPTIONS,
  CUSTOM_TEXT_MAX,
  CYCLE_OPTIONS,
  FLOW_OPTIONS,
  GPAL_FIELDS,
  NOTES_MAX,
  OTHER,
  cleanCount,
  gpalWarning,
  lmpMessage,
  lmpProblem,
  localToday,
} from '../utils/menstrual';

interface Props {
  value: MenstrualHistory | undefined;
  onChange: (patch: Partial<MenstrualHistory>) => void;
  isMale: boolean;
}

// Where each GPAL tooltip sits so it stays on screen: 2 columns on phones, 4 from sm up.
const TIP_POSITION = [
  'left-0',
  'right-0 sm:right-auto sm:left-1/2 sm:-translate-x-1/2',
  'left-0 sm:left-1/2 sm:-translate-x-1/2',
  'right-0',
];

const FIELD =
  'w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 outline-hidden';

const NotesBox: React.FC<{
  id: string;
  label: string;
  placeholder: string;
  value?: string;
  onChange: (text: string) => void;
}> = ({ id, label, placeholder, value, onChange }) => (
  <div className="space-y-1">
    <label htmlFor={id} className="text-xs text-slate-500 dark:text-slate-400">{label}</label>
    <textarea
      id={id}
      rows={2}
      maxLength={NOTES_MAX}
      placeholder={placeholder}
      value={value || ''}
      onChange={e => onChange(e.target.value)}
      className={`${FIELD} resize-y`}
    />
  </div>
);

const ChoiceGroup: React.FC<{
  label: string;
  name: string;
  options: string[];
  value?: string;
  other?: string;
  onChange: (choice: string, other: string) => void;
}> = ({ label, name, options, value, other, onChange }) => (
  <fieldset className="space-y-1.5 min-w-0">
    <legend className="text-xs text-slate-500 dark:text-slate-400 mb-1">{label}</legend>
    {options.map(opt => {
      const checked = value === opt;
      return (
        <label key={opt} className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer w-fit">
          <input
            type="radio"
            name={name}
            checked={checked}
            onChange={() => onChange(opt, opt === OTHER ? other || '' : '')}
            onClick={() => checked && onChange('', '')}
            className="w-4 h-4 accent-slate-900 dark:accent-slate-100 cursor-pointer"
          />
          {opt}
        </label>
      );
    })}
    {value === OTHER && (
      <input
        type="text"
        aria-label={`${label}, other`}
        placeholder="Type here"
        maxLength={CUSTOM_TEXT_MAX}
        value={other || ''}
        onChange={e => onChange(OTHER, e.target.value)}
        className={FIELD}
      />
    )}
  </fieldset>
);

export const MenstrualHistorySection: React.FC<Props> = ({ value, onChange, isMale }) => {
  const m = value || {};
  const baseId = useId();
  const today = localToday();

  // The date box keeps what is being typed; only a complete, valid date is saved to the visit.
  const [lmpDraft, setLmpDraft] = useState(m.lmp || '');
  const [lmpTouched, setLmpTouched] = useState(false);
  const problem = lmpProblem(lmpDraft, today);
  const showProblem = problem === 'future' || (lmpTouched && problem !== '');

  const onLmp = (v: string) => {
    setLmpDraft(v);
    if (v === '' || lmpProblem(v, today) === '') onChange({ lmp: v });
  };

  const warning = gpalWarning(m);

  return (
    <section
      aria-label="Menstrual and obstetric history"
      className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Menstrual & Obstetric History</h4>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={!!m.notApplicable}
            onChange={e => onChange({ notApplicable: e.target.checked })}
            className="w-4 h-4 accent-slate-900 dark:accent-slate-100 cursor-pointer"
          />
          Not applicable
        </label>
      </div>

      {m.notApplicable ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Marked not applicable for this visit. Anything entered earlier is kept and comes back if you untick this.
        </p>
      ) : (
        <>
          {isMale && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              This is usually not applicable for male patients. Tick Not applicable if so.
            </p>
          )}

          <div className="space-y-1">
            <label htmlFor={`${baseId}-lmp`} className="text-xs text-slate-500 dark:text-slate-400">LMP (Last Menstrual Period)</label>
            <div className="relative">
              <CalendarDays aria-hidden className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id={`${baseId}-lmp`}
                type="date"
                placeholder="Select date"
                value={lmpDraft}
                min="1900-01-01"
                max={today}
                aria-invalid={showProblem}
                aria-describedby={showProblem ? `${baseId}-lmp-err` : undefined}
                onChange={e => onLmp(e.target.value)}
                onBlur={() => setLmpTouched(true)}
                className={`${FIELD} pl-8 dark:scheme-dark`}
              />
            </div>
            {showProblem && (
              <p id={`${baseId}-lmp-err`} role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                {lmpMessage(problem)}
              </p>
            )}
          </div>

          <NotesBox
            id={`${baseId}-lmp-notes`}
            label="Additional LMP Details (Optional)"
            placeholder="Enter additional details about the patient's last menstrual period..."
            value={m.lmpNotes}
            onChange={t => onChange({ lmpNotes: t })}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ChoiceGroup
              label="Cycle length"
              name={`${baseId}-cycle`}
              options={CYCLE_OPTIONS}
              value={m.cycleLength}
              other={m.cycleLengthOther}
              onChange={(c, o) => onChange({ cycleLength: c, cycleLengthOther: o })}
            />
            <ChoiceGroup
              label="Bleeding duration"
              name={`${baseId}-bleeding`}
              options={BLEEDING_OPTIONS}
              value={m.bleedingDuration}
              other={m.bleedingDurationOther}
              onChange={(c, o) => onChange({ bleedingDuration: c, bleedingDurationOther: o })}
            />
          </div>

          <ChoiceGroup
            label="Menstrual flow"
            name={`${baseId}-flow`}
            options={FLOW_OPTIONS}
            value={m.flow}
            onChange={c => onChange({ flow: c })}
          />

          <NotesBox
            id={`${baseId}-flow-notes`}
            label="Additional Menstrual Flow Details (Optional)"
            placeholder="Enter additional details about menstrual flow..."
            value={m.flowNotes}
            onChange={t => onChange({ flowNotes: t })}
          />

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
            <h5 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Obstetric History (GPAL)</h5>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {GPAL_FIELDS.map((g, i) => {
                const id = `${baseId}-${g.key}`;
                return (
                  <div key={g.key} className="group relative space-y-1">
                    <label htmlFor={id} className="text-xs text-slate-500 dark:text-slate-400">
                      {g.letter}
                      <span className="sr-only"> ({g.name})</span>
                    </label>
                    <input
                      id={id}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={2}
                      placeholder="0"
                      aria-describedby={`${id}-tip`}
                      value={m[g.key] || ''}
                      onChange={e => onChange({ [g.key]: cleanCount(e.target.value) })}
                      className={FIELD}
                    />
                    <span
                      id={`${id}-tip`}
                      role="tooltip"
                      className={`pointer-events-none absolute bottom-full mb-1 z-10 w-52 rounded-lg bg-slate-900 dark:bg-slate-100 px-2.5 py-1.5 text-[11px] leading-snug text-white dark:text-slate-900 shadow-lg opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 ${TIP_POSITION[i]}`}
                    >
                      {g.help}
                    </span>
                  </div>
                );
              })}
            </div>
            {warning && (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                {warning}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
};
