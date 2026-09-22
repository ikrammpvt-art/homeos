import React from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  Users, 
  Stethoscope, 
  FileText, 
  Award, 
  Activity, 
  Layers, 
  PlusCircle,
  Sparkles,
  ClipboardList,
  FileSpreadsheet
} from 'lucide-react';

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab, stats } = useClinic();

  const navItems = [
    {
      id: 'sheet' as const,
      label: 'Daily OPD Sheet',
      sublabel: 'Live Google Sheet View',
      icon: FileSpreadsheet,
      badge: 'Live',
      color: 'text-emerald-600',
      activeBg: 'bg-emerald-50 border-emerald-600 text-emerald-900',
    },
    {
      id: 'casepaper' as const,
      label: 'Consultation Desk',
      sublabel: 'OPD Visit Case Paper',
      icon: Stethoscope,
      badge: 'Active',
      color: 'text-teal-600',
      activeBg: 'bg-teal-50 border-teal-600 text-teal-900',
    },
    {
      id: 'opd' as const,
      label: 'OPD Triage & Queue',
      sublabel: 'Vitals & Check-in',
      icon: ClipboardList,
      badge: `${stats.pendingPatients} waiting`,
      color: 'text-amber-600',
      activeBg: 'bg-amber-50 border-amber-600 text-amber-900',
    },
    {
      id: 'patients' as const,
      label: 'Patient Master',
      sublabel: 'Form22 Registration',
      icon: Users,
      badge: 'PRN',
      color: 'text-indigo-600',
      activeBg: 'bg-indigo-50 border-indigo-600 text-indigo-900',
    },
    {
      id: 'repertory' as const,
      label: 'Radar Repertory',
      sublabel: 'Synthesis Grid & Materia',
      icon: Layers,
      badge: 'Radar',
      color: 'text-indigo-600',
      activeBg: 'bg-indigo-50 border-indigo-600 text-indigo-900',
    },
    {
      id: 'matrix' as const,
      label: 'Functional Matrix',
      sublabel: 'FMCN 7-Nodes & Timeline',
      icon: Activity,
      badge: 'FMCN',
      color: 'text-emerald-600',
      activeBg: 'bg-emerald-50 border-emerald-600 text-emerald-900',
    },
    {
      id: 'certificates' as const,
      label: 'Certificates & Letters',
      sublabel: 'Fitness, Leave, Referral',
      icon: Award,
      badge: 'Print',
      color: 'text-purple-600',
      activeBg: 'bg-purple-50 border-purple-600 text-purple-900',
    },
  ];

  return (
    <aside className="w-64 bg-white border-r border-slate-200 flex flex-col shrink-0 min-h-[calc(100vh-85px)] select-none">
      {/* Clinic Logo Header */}
      <div className="p-4 border-b border-slate-100 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-700 flex items-center justify-center text-white font-bold text-lg shadow-md shadow-teal-500/20">
          🌿
        </div>
        <div>
          <div className="font-extrabold text-sm text-slate-900 tracking-tight">Sanjeevani EMR</div>
          <div className="text-[11px] text-teal-700 font-medium">Homeopathy SaaS v2.4</div>
        </div>
      </div>

      {/* Nav links */}
      <div className="p-3 space-y-1.5 flex-1">
        <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Clinical Modules
        </div>

        {navItems.map(item => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center justify-between p-3 rounded-xl border text-left transition-all ${
                isActive
                  ? `${item.activeBg} font-semibold shadow-xs`
                  : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className={`p-2 rounded-lg ${isActive ? 'bg-white shadow-xs' : 'bg-slate-100'}`}>
                  <Icon className={`w-4 h-4 ${isActive ? item.color : 'text-slate-500'}`} />
                </div>
                <div>
                  <div className="text-xs font-semibold">{item.label}</div>
                  <div className="text-[10px] text-slate-400 font-normal">{item.sublabel}</div>
                </div>
              </div>

              {item.badge && (
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                    isActive
                      ? 'bg-white/80 text-slate-800'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Quick Action Box */}
      <div className="p-3 border-t border-slate-100">
        <button
          onClick={() => setActiveTab('patients')}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-teal-600 hover:bg-teal-700 active:scale-[0.98] text-white rounded-xl text-xs font-bold shadow-md shadow-teal-600/20 transition-all cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          <span>New Patient (PRN)</span>
        </button>
      </div>

      {/* Footer Info */}
      <div className="p-3 bg-slate-50 border-t border-slate-100 text-center">
        <p className="text-[10px] text-slate-400">ATS Medical Systems • Certified</p>
        <p className="text-[10px] text-slate-400">Organon & Kent Classical Standard</p>
      </div>
    </aside>
  );
};
