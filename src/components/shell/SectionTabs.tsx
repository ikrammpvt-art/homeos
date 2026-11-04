import React from 'react';
import type { AppTab, SectionView } from '../../utils/shellNav';

/**
 * Switches between the screens of one place (Today: Register / Queue & vitals; Patients: Intake / All records).
 * Hidden when the place has a single screen.
 */
export const SectionTabs: React.FC<{ label: string; views: SectionView[]; activeTab: AppTab; onSelect: (tab: AppTab) => void }> = ({ label, views, activeTab, onSelect }) => {
  if (views.length < 2) return null;
  return (
    <nav aria-label={`${label} screens`} className="app-page app-subnav no-print">
      <div className="inline-flex max-w-full overflow-x-auto p-1 gap-1 rounded-full bg-slate-900/5 dark:bg-white/5">
        {views.map(view => {
          const isActive = view.tab === activeTab;
          return (
            <button
              key={view.tab}
              type="button"
              data-tile
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelect(view.tab)}
              className={`min-h-11 px-4 rounded-full text-sm whitespace-nowrap cursor-pointer transition-colors ${
                isActive
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {view.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
