import React from 'react';
import { useClinic } from '../context/ClinicContext';

interface DoctorGatekeeperProps {
  moduleName?: string;
  moduleIcon?: 'sheet' | 'casepaper' | 'repertory' | 'masterdata';
}

const TITLES: Record<string, string> = {
  sheet: 'Daily OPD Master Sheet',
  masterdata: 'Client Master Database',
  repertory: 'Radar Repertory',
  casepaper: 'Consultation Desk (Case Paper and Audio)',
};

/** Shown when a front desk account opens a section that is for doctors. The server enforces this too. */
export const DoctorGatekeeper: React.FC<DoctorGatekeeperProps> = ({ moduleName, moduleIcon = 'casepaper' }) => {
  const { setActiveTab } = useClinic();
  const title = moduleName || TITLES[moduleIcon] || TITLES.casepaper;

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">{title} is for doctors</h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Your front desk account can register patients and manage the OPD queue. To open this section, sign in with a doctor account.
        </p>
        <button
          type="button"
          onClick={() => setActiveTab('opd')}
          className="mt-5 w-full h-11 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700"
        >
          Go to OPD queue
        </button>
      </div>
    </div>
  );
};
