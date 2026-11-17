import React from 'react';
import type { MenstrualHistory } from '../types';
import { menstrualSummary } from '../utils/menstrual';

/** Read-only line for the case paper and past visits. Shows nothing when the visit has no menstrual record. */
export const MenstrualSummary: React.FC<{ value: MenstrualHistory | undefined | null; className?: string }> = ({ value, className = '' }) => {
  const summary = menstrualSummary(value);
  if (!summary) return null;
  return (
    <div className={`text-xs text-slate-700 dark:text-slate-300 ${className}`}>
      <span className="font-bold text-slate-800 dark:text-slate-200">Menstrual & Obstetric: </span>
      {summary.notApplicable ? (
        <span>Not applicable</span>
      ) : (
        summary.items.map((it, i) => (
          <span key={it.label}>
            {i > 0 && <span className="text-slate-400 dark:text-slate-500">, </span>}
            <span className="text-slate-500 dark:text-slate-400">{it.label} </span>
            <span className="font-medium whitespace-pre-line">{it.value}</span>
          </span>
        ))
      )}
    </div>
  );
};
