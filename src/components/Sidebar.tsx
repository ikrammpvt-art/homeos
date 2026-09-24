import React from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { 
  Users, 
  Stethoscope, 
  Layers, 
  PlusCircle,
  ClipboardList,
  FileSpreadsheet,
  Lock,
  Key
} from 'lucide-react';

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab } = useClinic();
  const { isReceptionist, setIsLoginModalOpen } = useAuth();

  const doctorModules = [
    {
      id: 'sheet' as const,
      label: 'Daily OPD Register',
      sublabel: 'Patient Register & Ledger',
      icon: FileSpreadsheet,
      color: 'text-emerald-600',
      activeBg: 'bg-emerald-50 border-emerald-600 text-emerald-900',
      restricted: true,
    },
    {
      id: 'casepaper' as const,
      label: 'Consultation Desk',
      sublabel: 'OPD Visit Case Paper',
      icon: Stethoscope,
      color: 'text-teal-600',
      activeBg: 'bg-teal-50 border-teal-600 text-teal-900',
      restricted: true,
    },
    {
      id: 'repertory' as const,
      label: 'Radar Repertory',
      sublabel: 'Synthesis Grid & Materia',
      icon: Layers,
      color: 'text-indigo-600',
      activeBg: 'bg-indigo-50 border-indigo-600 text-indigo-900',
      restricted: true,
    },
  ];

  const frontDeskModules = [
    {
      id: 'opd' as const,
      label: 'OPD Triage & Queue',
      sublabel: 'Vitals & Check-in',
      icon: ClipboardList,
      color: 'text-amber-600',
      activeBg: 'bg-amber-50 border-amber-600 text-amber-900',
      restricted: false,
    },
    {
      id: 'patients' as const,
      label: 'Patient Master',
      sublabel: 'Form22 Registration',
      icon: Users,
      color: 'text-indigo-600',
      activeBg: 'bg-indigo-50 border-indigo-600 text-indigo-900',
      restricted: false,
    },
  ];

  const handleNavClick = (id: typeof activeTab, restricted: boolean) => {
    setActiveTab(id);
  };

  return (
    <aside className="w-64 bg-white border-r border-slate-200 flex flex-col shrink-0 min-h-[calc(100vh-85px)] select-none">
      {/* Clinic Logo Header */}
      <div className="p-4 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-700 flex items-center justify-center text-white font-bold text-lg shadow-md shadow-teal-500/20">
            🌿
          </div>
          <div>
            <div className="font-extrabold text-sm text-slate-900 tracking-tight">Sanjeevani EMR</div>
          </div>
        </div>
      </div>

      {/* Nav links */}
      <div className="p-3 space-y-4 flex-1 overflow-y-auto">
        {/* Front-Desk Operations */}
        <div>
          <div className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
            <span>Front Desk Intake</span>
            <span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-semibold">Reception</span>
          </div>
          <div className="space-y-1 mt-1">
            {frontDeskModules.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id, item.restricted)}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    isActive
                      ? `${item.activeBg} font-semibold shadow-xs`
                      : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-1.5 rounded-lg ${isActive ? 'bg-white shadow-xs' : 'bg-slate-100'}`}>
                      <Icon className={`w-4 h-4 ${isActive ? item.color : 'text-slate-500'}`} />
                    </div>
                    <div>
                      <div className="text-xs font-semibold">{item.label}</div>
                      <div className="text-[10px] text-slate-400 font-normal">{item.sublabel}</div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Doctor Clinical Modules */}
        <div>
          <div className="px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
            <span>Doctor Consultation</span>
            {isReceptionist ? (
              <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.2 rounded flex items-center gap-0.5">
                <Lock className="w-2.5 h-2.5" /> Doctor Only
              </span>
            ) : (
              <span className="text-[9px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded">
                Master Clearance
              </span>
            )}
          </div>
          <div className="space-y-1 mt-1">
            {doctorModules.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const isLocked = isReceptionist && item.restricted;

              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id, item.restricted)}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    isActive
                      ? `${item.activeBg} font-semibold shadow-xs`
                      : isLocked
                      ? 'border-transparent text-slate-400 hover:bg-slate-50 hover:text-slate-600'
                      : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-1.5 rounded-lg ${
                      isActive 
                        ? 'bg-white shadow-xs' 
                        : isLocked 
                        ? 'bg-slate-100/70 text-slate-400' 
                        : 'bg-slate-100'
                    }`}>
                      <Icon className={`w-4 h-4 ${isActive ? item.color : isLocked ? 'text-slate-400' : 'text-slate-500'}`} />
                    </div>
                    <div>
                      <div className="text-xs font-semibold flex items-center gap-1.5">
                        <span>{item.label}</span>
                        {isLocked && <Lock className="w-3 h-3 text-amber-500" />}
                      </div>
                      <div className="text-[10px] text-slate-400 font-normal">{item.sublabel}</div>
                    </div>
                  </div>

                  {isLocked && (
                    <span className="text-[9px] px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded font-bold flex items-center gap-0.5">
                      <Lock className="w-2.5 h-2.5" />
                      Locked
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Front Desk Security Notice */}
          {isReceptionist && (
            <div className="mt-3 p-2.5 bg-amber-50/70 border border-amber-200/80 rounded-xl text-[10px] text-amber-900/90 leading-tight">
              <div className="font-bold flex items-center gap-1 text-amber-900">
                <Lock className="w-3 h-3 text-amber-700" />
                <span>Clinical DB & Totality Protected</span>
              </div>
              <p className="mt-1 text-amber-800">
                178k Rubrics Repertory, Consultation Case Papers, and Daily Sheets require attending Doctor login.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Quick Action Box */}
      <div className="p-3 border-t border-slate-100 space-y-2">
        <button
          onClick={() => setActiveTab('patients')}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-teal-700 hover:bg-teal-800 active:scale-[0.98] text-white rounded-xl text-xs font-bold shadow-md shadow-teal-700/20 transition-all cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          <span>New Patient (Form22)</span>
        </button>

        {isReceptionist && (
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(true)}
            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 rounded-xl text-xs font-bold cursor-pointer transition-all"
          >
            <Key className="w-3.5 h-3.5 text-amber-600" />
            <span>Doctor Sign-In / Key</span>
          </button>
        )}
      </div>
    </aside>
  );
};
