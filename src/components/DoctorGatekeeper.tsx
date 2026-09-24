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
  moduleIcon?: 'sheet' | 'casepaper' | 'repertory';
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
      case 'repertory':
        return 'Radar Repertory & Synthesis Engine (178k Rubrics)';
      case 'casepaper':
      default:
        return 'Doctor Consultation Desk (Case Paper & Audio)';
    }
  };

  return (
    <div className="min-h-[calc(100vh-100px)] p-6 flex items-center justify-center bg-slate-100/70">
      <div className="w-full max-w-xl bg-white rounded-3xl border border-slate-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Banner */}
        <div className="p-8 bg-gradient-to-br from-teal-900 via-slate-900 to-emerald-950 text-white relative overflow-hidden">
          <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 w-40 h-40 bg-teal-500/10 rounded-full blur-2xl"></div>
          
          <div className="flex items-center gap-4 relative z-10">
            <div className="w-14 h-14 rounded-2xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center text-teal-300 shadow-inner">
              <Lock className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                  Doctor Clearance Only
                </span>
                <span className="text-xs text-slate-300 font-mono">ATS-SEC-01</span>
              </div>
              <h1 className="text-xl font-black tracking-tight text-white mt-1">
                {getModuleTitle()}
              </h1>
              <p className="text-xs text-teal-200/90 mt-0.5">
                Role Gatekeeper • Sanjeevani Classical Homeopathy EMR
              </p>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 md:p-8 space-y-6">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 leading-relaxed flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Front-Desk OPD Mode Active (Database & Records Protected):</span>
              <p className="mt-1 text-amber-800">
                Front-desk reception staff is authorized for patient registration (Form22) and clinical vital sign triage. To protect patient confidentiality and intellectual property, the <strong>178,000+ Rubric Database</strong>, psychological case papers, audio recordings, and daily doctor sheets are restricted to attending Doctors.
              </p>
            </div>
          </div>

          {/* Login Options */}
          <div className="space-y-4">
            {/* Authenticate with Doctor Credentials */}
            <div className="p-4 rounded-2xl border border-slate-200 hover:border-teal-400 transition-all bg-white">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Stethoscope className="w-4 h-4 text-teal-600" />
                  Doctor Verification & Clearance
                </span>
                <span className="text-[10px] text-teal-700 font-semibold bg-teal-50 px-2 py-0.5 rounded-md">
                  Google / OTP / PIN
                </span>
              </div>
              <button
                type="button"
                onClick={handleOpenDoctorAuth}
                className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm active:scale-[0.99]"
              >
                <Key className="w-4 h-4 text-teal-200" />
                <span>Doctor Sign-In (Google / Gmail OTP)</span>
              </button>
            </div>

            {/* Quick Key Entry */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-white">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5 mb-2">
                <Key className="w-4 h-4 text-amber-600" />
                Or Enter Doctor Security Key
              </span>
              <form onSubmit={handleKeyAuth} className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type="password"
                    placeholder="Enter Doctor Key (e.g. DR-2026)"
                    value={securityKey}
                    onChange={e => {
                      setSecurityKey(e.target.value);
                      setKeyError('');
                    }}
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 focus:bg-white text-xs rounded-xl border border-slate-300 font-mono focus:ring-2 focus:ring-teal-500 outline-hidden"
                  />
                  <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 active:scale-95 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer transition-all"
                >
                  Verify Key
                </button>
              </form>

              {keyError && (
                <div className="flex items-center gap-1.5 text-xs text-rose-600 font-medium mt-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{keyError}</span>
                </div>
              )}
            </div>
          </div>

          {/* Quick Return Navigation */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('opd')}
              className="flex items-center gap-1.5 font-bold text-teal-800 hover:text-teal-900 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Return to OPD Triage & Queue</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('patients')}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer transition-colors"
            >
              Form22 Patient Master
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
