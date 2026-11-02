import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { useHelpDesk } from '../context/HelpDeskContext';
import { useTheme } from '../context/ThemeContext';
import { 
  FileSpreadsheet, 
  Stethoscope, 
  Layers, 
  Users, 
  ClipboardList, 
  UserPlus, 
  Menu, 
  X, 
  Moon, 
  Sun, 
  LogOut, 
  ShieldCheck,
  ChevronRight,
  Database,
  Share2,
  Key,
  LifeBuoy
} from 'lucide-react';

export const MobileNav: React.FC = () => {
  const { activeTab, setActiveTab } = useClinic();
  const { user, isDoctor, isReceptionist, isOwner, isPlatformAdmin, logout, setIsStaffModalOpen, setIsAdminPanelOpen } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const helpDesk = useHelpDesk();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  React.useEffect(() => {
    const handleOpen = () => setIsDrawerOpen(true);
    window.addEventListener('open-mobile-drawer', handleOpen);
    return () => window.removeEventListener('open-mobile-drawer', handleOpen);
  }, []);

  const doctorNavItems = [
    { id: 'sheet' as const, label: 'OPD Sheet', icon: FileSpreadsheet },
    { id: 'casepaper' as const, label: 'Consult', icon: Stethoscope },
    { id: 'repertory' as const, label: 'Repertory', icon: Layers },
    { id: 'patients' as const, label: 'Intake', icon: UserPlus },
  ];

  const receptionistNavItems = [
    { id: 'opd' as const, label: 'Queue', icon: ClipboardList },
    { id: 'patients' as const, label: 'Intake', icon: UserPlus },
  ];

  const bottomItems = isDoctor ? doctorNavItems : receptionistNavItems;

  const handleNavigate = (tab: any) => {
    setActiveTab(tab);
    setIsDrawerOpen(false);
  };

  return (
    <>
      {/* Fixed Bottom Navigation Bar on Mobile (Phones & Small Tablets) */}
      <nav 
        aria-label="Mobile Bottom Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-lg px-2 py-1 flex items-center justify-around select-none transition-colors"
      >
        {bottomItems.map(item => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1 min-h-[48px] rounded-lg transition-all cursor-pointer ${
                isActive
                  ? 'text-teal-800 dark:text-teal-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <div className="relative">
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.5]' : 'stroke-[1.8]'}`} />
                {isActive && (
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 bg-teal-700 dark:bg-teal-400 rounded-full" />
                )}
              </div>
              <span className="text-[10px] tracking-tight mt-0.5">{item.label}</span>
            </button>
          );
        })}

        {/* More / Menu Button */}
        <button
          type="button"
          onClick={() => setIsDrawerOpen(true)}
          className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1 min-h-[48px] rounded-lg transition-all cursor-pointer ${
            isDrawerOpen
              ? 'text-teal-800 dark:text-teal-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Menu className="w-5 h-5 stroke-[1.8]" />
          <span className="text-[10px] tracking-tight mt-0.5">Menu</span>
        </button>
      </nav>

      {/* Slide-Over Mobile Drawer Backdrop */}
      {isDrawerOpen && (
        <div 
          onClick={() => setIsDrawerOpen(false)}
          className="md:hidden fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs animate-modal-backdrop"
        />
      )}

      {/* Slide-Over Mobile Drawer Content */}
      <div
        className={`md:hidden fixed top-0 bottom-0 right-0 z-50 w-[82%] max-w-sm bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col drawer-slide select-none ${
          isDrawerOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
        }`}
      >
        {/* Drawer Header */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {user?.avatar ? (
              <img src={user.avatar} alt={user.name} className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700" />
            ) : (
              <div className="w-9 h-9 rounded-full bg-teal-800 text-white flex items-center justify-center font-bold text-xs">
                {user?.name.slice(0, 2).toUpperCase() || 'DR'}
              </div>
            )}
            <div>
              <div className="font-bold text-xs text-slate-900 dark:text-slate-100">{user?.name}</div>
              <div className="text-[11px] text-teal-800 dark:text-teal-400 font-medium">
                Clinic: {user?.clinicCode || 'PEACE'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDrawerOpen(false)}
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close Menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Navigation Links */}
        <div className="p-3 flex-1 overflow-y-auto space-y-1">
          <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Navigation Modules
          </div>

          {/* Doctor Modules */}
          {isDoctor && (
            <>
              <button
                type="button"
                onClick={() => handleNavigate('sheet')}
                className={`w-full flex items-center justify-between p-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'sheet'
                    ? 'bg-teal-50 dark:bg-slate-800 text-teal-900 dark:text-teal-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Daily OPD Register</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => handleNavigate('casepaper')}
                className={`w-full flex items-center justify-between p-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'casepaper'
                    ? 'bg-teal-50 dark:bg-slate-800 text-teal-900 dark:text-teal-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Stethoscope className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Consultation Desk</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => handleNavigate('repertory')}
                className={`w-full flex items-center justify-between p-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'repertory'
                    ? 'bg-teal-50 dark:bg-slate-800 text-teal-900 dark:text-teal-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Layers className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Radar Repertory Desk</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
            </>
          )}

          {/* Master Client Data (Accessible to Doctor & Front Desk) */}
          <button
            type="button"
            onClick={() => handleNavigate('masterdata')}
            className={`w-full flex items-center justify-between p-3 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'masterdata'
                ? 'bg-teal-50 dark:bg-slate-800 text-teal-900 dark:text-teal-300'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
          >
            <div className="flex items-center gap-3">
              <Database className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>Master Client Data</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>

          {/* Front Desk Modules */}
          <button
            type="button"
            onClick={() => handleNavigate('opd')}
            className={`w-full flex items-center justify-between p-3 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'opd'
                ? 'bg-teal-50 dark:bg-slate-800 text-teal-900 dark:text-teal-300'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
          >
            <div className="flex items-center gap-3">
              <ClipboardList className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>OPD Queue & Vitals</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => handleNavigate('patients')}
            className={`w-full flex items-center justify-between p-3 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'patients'
                ? 'bg-teal-50 dark:bg-slate-800 text-teal-900 dark:text-teal-300'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
          >
            <div className="flex items-center gap-3">
              <UserPlus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>Patient Intake (New / Follow-up)</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        {/* Drawer Footer Actions */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          {isPlatformAdmin && (
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(false);
                setIsAdminPanelOpen(true);
              }}
              className="w-full min-h-11 flex items-center p-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              Platform admin
            </button>
          )}

          {/* Owner: staff accounts */}
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(false);
                setIsStaffModalOpen(true);
              }}
              className="w-full flex items-center justify-between p-2.5 rounded-lg bg-teal-50/80 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-900 dark:text-teal-300 cursor-pointer shadow-2xs"
            >
              <div className="flex items-center gap-2.5">
                <Key className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span>Staff accounts</span>
              </div>
              <Share2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            </button>
          )}

          {helpDesk.available && (
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(false);
                helpDesk.open();
              }}
              className="w-full flex items-center justify-between p-2.5 min-h-11 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <LifeBuoy className="w-4 h-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>Help desk</span>
              </div>
              {helpDesk.unread > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-teal-800 text-white text-[10px] font-bold flex items-center justify-center" aria-label={`${helpDesk.unread} new ${helpDesk.unread === 1 ? 'reply' : 'replies'}`}>
                  {helpDesk.unread}
                </span>
              )}
            </button>
          )}

          {/* Eye-Comfort Mode Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center justify-between p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-teal-700" />}
              <span>{isDark ? 'Day Theme' : 'Evening Eye-Comfort'}</span>
            </div>
            <span className="text-[10px] text-slate-400 font-mono">{isDark ? 'Dark' : 'Light'}</span>
          </button>

          {/* Sign Out Button */}
          <button
            type="button"
            onClick={() => {
              setIsDrawerOpen(false);
              logout();
            }}
            className="w-full flex items-center justify-center gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 text-xs font-bold cursor-pointer hover:bg-rose-100 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out Session</span>
          </button>
        </div>
      </div>
    </>
  );
};
