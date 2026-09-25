import React from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { 
  Users, 
  Stethoscope, 
  Layers, 
  UserPlus, 
  ClipboardList, 
  FileSpreadsheet, 
  Lock,
  Database,
  Share2,
  Key
} from 'lucide-react';

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab } = useClinic();
  const { isDoctor, isReceptionist, setIsStaffModalOpen } = useAuth();

  const doctorModules = [
    {
      id: 'sheet' as const,
      label: 'Daily OPD Register',
      icon: FileSpreadsheet,
      restricted: true,
    },
    {
      id: 'casepaper' as const,
      label: 'Consultation Desk',
      icon: Stethoscope,
      restricted: true,
    },
    {
      id: 'masterdata' as const,
      label: 'Master Client Data',
      icon: Database,
      restricted: true,
    },
    {
      id: 'repertory' as const,
      label: 'Radar Repertory',
      icon: Layers,
      restricted: true,
    },
  ];

  const frontDeskModules = [
    {
      id: 'opd' as const,
      label: 'OPD Queue & Intake',
      icon: ClipboardList,
      restricted: false,
    },
    {
      id: 'patients' as const,
      label: 'Patient Records',
      icon: Users,
      restricted: false,
    },
  ];

  return (
    <aside className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0 min-h-[calc(100vh-61px)] select-none transition-colors duration-150">
      {/* Nav links */}
      <div className="p-3 space-y-5 flex-1 overflow-y-auto">
        {/* Front-Desk Operations */}
        <div>
          <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Front Desk
          </div>
          <div className="space-y-1 mt-1.5">
            {frontDeskModules.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer text-xs ${
                    isActive
                      ? 'bg-teal-50/80 dark:bg-slate-800/90 text-teal-900 dark:text-teal-400 font-bold border-l-3 border-teal-700 dark:border-teal-500 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-teal-800 dark:text-teal-400' : 'text-slate-400 dark:text-slate-500'}`} />
                    <span>{item.label}</span>
                  </div>
                </button>
              );
            })}

            {isDoctor && (
              <button
                type="button"
                onClick={() => setIsStaffModalOpen(true)}
                className="w-full mt-2 flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors cursor-pointer text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50/70 hover:bg-teal-100/70 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-teal-200/80 dark:border-teal-900 shadow-2xs"
                title="Generate & Share Front Desk Link / Staff PIN"
              >
                <div className="flex items-center gap-2">
                  <Key className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  <span>Front Desk PIN & Link</span>
                </div>
                <Share2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              </button>
            )}
          </div>
        </div>

        {/* Doctor Clinical Modules */}
        <div>
          <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center justify-between">
            <span>Clinical Workspace</span>
            {isReceptionist && (
              <span className="text-[10px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded font-semibold border border-amber-200 dark:border-amber-800/60">
                Doctor Only
              </span>
            )}
          </div>
          <div className="space-y-1 mt-1.5">
            {doctorModules.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const isLocked = isReceptionist && item.restricted;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer text-xs ${
                    isActive
                      ? 'bg-teal-50/80 dark:bg-slate-800/90 text-teal-900 dark:text-teal-400 font-bold border-l-3 border-teal-700 dark:border-teal-500 shadow-2xs'
                      : isLocked
                      ? 'text-slate-400 dark:text-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/40 hover:text-slate-600 dark:hover:text-slate-400 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-teal-800 dark:text-teal-400' : isLocked ? 'text-slate-300 dark:text-slate-600' : 'text-slate-400 dark:text-slate-500'
                    }`} />
                    <span>{item.label}</span>
                  </div>
                  {isLocked && <Lock className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Action */}
      <div className="p-3 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('patients')}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-[0.99] text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>Patient Intake (New / Follow-up)</span>
        </button>
      </div>
    </aside>
  );
};
