import React from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { useHelpDesk } from '../context/HelpDeskContext';
import { 
  Users, 
  Stethoscope, 
  Layers, 
  UserPlus, 
  ClipboardList, 
  FileSpreadsheet, 
  Lock,
  Database,
  MessageSquare,
  LifeBuoy
} from 'lucide-react';

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab, stats, setIsWhatsAppOpen } = useClinic();
  const { isDoctor, isReceptionist } = useAuth();
  const helpDesk = useHelpDesk();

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
      restricted: false,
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
      badge: stats.pendingPatients > 0 ? `${stats.pendingPatients} waiting` : undefined,
      badgePulse: stats.pendingPatients > 0,
    },
    {
      id: 'patients' as const,
      label: 'Patient Records',
      icon: Users,
      restricted: false,
      badge: stats.totalPatients > 0 ? `${stats.totalPatients}` : undefined,
      badgePulse: false,
    },
  ];

  return (
    <aside className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 flex flex-col shrink-0 min-h-[calc(100vh-61px)] select-none transition-colors duration-150">
      {/* Nav links */}
      <div className="p-3 space-y-5 flex-1 overflow-y-auto">
        {/* Front-Desk Operations */}
        <div>
          <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400">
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
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer text-xs ${
                    isActive
                      ? 'bg-teal-700/10 dark:bg-teal-400/15 text-teal-900 dark:text-teal-200 font-bold shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 transition-colors ${isActive ? 'text-teal-800 dark:text-teal-400' : 'text-slate-400 dark:text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                    {item.badge && (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        item.badgePulse
                          ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono'
                      }`}>
                        {item.badgePulse && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>}
                        <span>{item.badge}</span>
                      </span>
                    )}
                    {isActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-teal-700 dark:bg-teal-400 shrink-0"></span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Doctor Clinical Modules */}
        <div>
          <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400 flex items-center justify-between">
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
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer text-xs ${
                    isActive
                      ? 'bg-teal-700/10 dark:bg-teal-400/15 text-teal-900 dark:text-teal-200 font-bold shadow-2xs'
                      : isLocked
                      ? 'text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/40 hover:text-slate-600 dark:hover:text-slate-400 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 transition-colors ${
                      isActive ? 'text-teal-800 dark:text-teal-400' : isLocked ? 'text-slate-300 dark:text-slate-500' : 'text-slate-400 dark:text-slate-400'
                    }`} />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {isLocked ? (
                    <Lock className="w-3 h-3 text-slate-400 dark:text-slate-400 shrink-0 ml-2" />
                  ) : isActive ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-700 dark:bg-teal-400 shrink-0 ml-2"></span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Action */}
      <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
        {!isReceptionist && (
        <button
          type="button"
          onClick={() => setIsWhatsAppOpen(true)}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-all cursor-pointer text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100/80 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/60 font-semibold shadow-2xs group"
          title="Open Meta WhatsApp Cloud CRM & AI Clinical Desk"
        >
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 group-hover:scale-110 transition-transform" />
            <span className="truncate">WhatsApp CRM</span>
          </div>
          <span className="px-1.5 py-0.2 rounded text-[9px] bg-emerald-600 text-white font-mono font-bold">
            AI Bot
          </span>
        </button>
        )}

        {helpDesk.available && (
          <button
            type="button"
            onClick={helpDesk.open}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
            title="Write to HomeOS support and read the answers"
          >
            <span className="flex items-center gap-2 min-w-0">
              <LifeBuoy className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <span className="truncate">Help desk</span>
            </span>
            {helpDesk.unread > 0 && (
              <span className="min-w-5 h-5 px-1.5 rounded-full bg-teal-800 text-white text-[10px] font-bold flex items-center justify-center" aria-label={`${helpDesk.unread} new ${helpDesk.unread === 1 ? 'reply' : 'replies'}`}>
                {helpDesk.unread}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('patients')}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-[0.97] text-white rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>Patient Intake (New / Follow-up)</span>
        </button>
      </div>
    </aside>
  );
};
