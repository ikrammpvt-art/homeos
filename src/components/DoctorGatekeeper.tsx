import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useClinic } from '../context/ClinicContext';
import { 
  ShieldCheck, 
  Lock, 
  Key, 
  Stethoscope, 
  ArrowLeft, 
  AlertCircle,
  FileSpreadsheet,
  Layers,
  FileText,
  UserCheck
} from 'lucide-react';

interface DoctorGatekeeperProps {
  moduleName?: string;
  moduleIcon?: 'sheet' | 'casepaper' | 'repertory' | 'masterdata';
}

export const DoctorGatekeeper: React.FC<DoctorGatekeeperProps> = ({ 
  moduleName = 'Consultation Desk', 
  moduleIcon = 'casepaper' 
}) => {
  const { loginWithKey, setIsLoginModalOpen } = useAuth();
  const { setActiveTab } = useClinic();
  
  const [securityKey, setSecurityKey] = useState('');
  const [keyError, setKeyError] = useState('');

  const handleOpenDoctorAuth = () => {
    setIsLoginModalOpen(true);
  };

  const handleKeyAuth = (e: React.FormEvent) => {
    e.preventDefault();
    if (!securityKey.trim()) {
      setKeyError('Please enter doctor security key (e.g. DR-2026)');
      return;
    }
    const res = loginWithKey(securityKey);
    if (!res.success) {
      setKeyError(res.message);
    } else {
      setKeyError('');
    }
  };

  const getModuleTitle = () => {
    switch (moduleIcon) {
      case 'sheet':
        return 'Daily OPD Master Sheet';
      case 'masterdata':
        return 'Client Master Database (Full Records & Billing)';
      case 'repertory':
        return 'Radar Repertory & Synthesis Engine (178k Rubrics)';
      case 'casepaper':
      default:
        return 'Doctor Consultation Desk (Case Paper & Audio)';
    }
  };

  return (
    <div className="min-h-[calc(100vh-100px)] p-6 flex items-center justify-center bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden animate-in fade-in duration-200">
        {/* Banner */}
        <div className="p-6 bg-slate-900 text-white border-b border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-lg bg-teal-800 flex items-center justify-center text-teal-100 shadow-xs">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-mono">
                  Doctor Clearance Only
                </span>
              </div>
              <h1 className="text-base font-bold tracking-tight text-white mt-1">
                {getModuleTitle()}
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Restricted Clinical Module • Attending Physician Access
              </p>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5">
          <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-slate-900 dark:text-slate-100">Front-Desk Staff Protection:</span>
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                Front-desk staff accounts are authorized for patient registration and vital triage. Clinical case histories, audio recordings, and repertory analysis are restricted to attending physicians.
              </p>
            </div>
          </div>

          {/* Login Options */}
          <div className="space-y-3">
            {/* Authenticate with Doctor Credentials */}
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Stethoscope className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  Doctor Verification
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                  Google Account
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenDoctorAuth}
                className="w-full py-2 px-4 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
              >
                <Key className="w-3.5 h-3.5 text-teal-200" />
                <span>Doctor Sign-In (Google)</span>
              </button>
            </div>

            {/* Quick Key Entry */}
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Key className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                Or Enter Doctor Security Key
              </span>
              <form onSubmit={handleKeyAuth} className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type="password"
                    placeholder="Enter Key (e.g. DR-2026)"
                    value={securityKey}
                    onChange={e => {
                      setSecurityKey(e.target.value);
                      setKeyError('');
                    }}
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-mono focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700 outline-hidden"
                  />
                  <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-2.5" />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer transition-colors"
                >
                  Verify
                </button>
              </form>

              {keyError && (
                <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 font-medium mt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{keyError}</span>
                </div>
              )}
            </div>
          </div>

          {/* Quick Return Navigation */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('opd')}
              className="flex items-center gap-1.5 font-semibold text-teal-800 dark:text-teal-400 hover:text-teal-900 dark:hover:text-teal-300 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to OPD Queue</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('patients')}
              className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium rounded-lg cursor-pointer transition-colors"
            >
              Patient Master
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
