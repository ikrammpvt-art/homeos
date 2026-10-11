import { clinicDate } from '../services/clinicDate';
import { apiFetch } from '../services/apiClient';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { AuditLogEntry } from '../types';
import { 
  ShieldAlert, 
  X, 
  Search, 
  Filter, 
  Download, 
  RefreshCw, 
  CheckCircle2, 
  AlertTriangle, 
  Lock, 
  FileText, 
  UserCheck, 
  Stethoscope,
  Activity,
  Calendar,
  Clock
} from 'lucide-react';

interface SecurityAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SecurityAuditModal: React.FC<SecurityAuditModalProps> = ({ isOpen, onClose }) => {
  const { user } = useAuth();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'doctor' | 'receptionist'>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'info' | 'security'>('all');

  const fetchLogs = async () => {
    setIsLoading(true);
    try {
      const clinicCode = user?.clinicCode || 'PEACE';
      const res = await apiFetch(`/api/audit-logs?clinicCode=${encodeURIComponent(clinicCode)}`);
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
      }
    } catch (e) {
      console.warn('Failed to load audit logs:', e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchLogs();
    }
  }, [isOpen, user?.clinicCode]);

  if (!isOpen) return null;

  const filteredLogs = logs.filter(log => {
    if (roleFilter !== 'all' && log.role !== roleFilter) return false;
    if (severityFilter !== 'all' && (log.severity || 'info') !== severityFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchPrn = log.prn?.toLowerCase().includes(q);
      const matchPatient = log.patientName?.toLowerCase().includes(q);
      const matchActor = log.actorName.toLowerCase().includes(q);
      const matchDetails = log.details.toLowerCase().includes(q);
      const matchAction = log.action.toLowerCase().includes(q);
      return matchPrn || matchPatient || matchActor || matchDetails || matchAction;
    }
    return true;
  });

  const exportCsv = () => {
    const headers = ['Timestamp', 'Date', 'Time', 'Actor', 'Role', 'Clinic', 'Action', 'Severity', 'PRN', 'Patient Name', 'Details'];
    const rows = filteredLogs.map(l => [
      `"${l.timestamp}"`,
      `"${l.dateFormatted}"`,
      `"${l.timeFormatted}"`,
      `"${l.actorName.replace(/"/g, '""')}"`,
      `"${l.role}"`,
      `"${l.clinicCode}"`,
      `"${l.action}"`,
      `"${l.severity || 'info'}"`,
      `"${l.prn || ''}"`,
      `"${(l.patientName || '').replace(/"/g, '""')}"`,
      `"${l.details.replace(/"/g, '""')}"`,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Clinical_Audit_Trail_${user?.clinicCode || 'PEACE'}_${clinicDate()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getActionBadge = (action: string, severity?: string) => {
    switch (action) {
      case 'PATIENT_REGISTERED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">Intake / Form22</span>;
      case 'VITALS_RECORDED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-300">OPD Vitals</span>;
      case 'CASE_PAPER_ACCESSED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-300">Case Paper</span>;
      case 'PRESCRIPTION_MODIFIED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-300">Prescription</span>;
      case 'LOCKOUT_TRIGGERED':
      case 'SECURITY_ENFORCEMENT':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">Security Alert</span>;
      case 'SCREEN_LOCKED':
      case 'SCREEN_UNLOCKED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">Privacy Lock</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">{action}</span>;
    }
  };

  return (
    <div className="fixed inset-0 z-50 backdrop-blur-sm bg-slate-950/60 flex items-center justify-center p-4 animate-modal-backdrop">
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh] animate-modal-dialog">
        {/* Header */}
        <div className="p-6 bg-gradient-to-r from-slate-900 via-teal-950 to-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center text-teal-300 shadow-inner">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30">
                  Medical Legal Compliance
                </span>
                <span className="text-xs text-slate-300 font-mono">Clinic: {user?.clinicCode || 'PEACE'}</span>
              </div>
              <h2 className="text-lg font-black text-white mt-0.5">
                Medical Audit Trail ("Who Touched What")
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={exportCsv}
              className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              title="Download official compliance CSV log"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={fetchLogs}
              disabled={isLoading}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Refresh Audit Logs"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-teal-400' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filters Bar */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by PRN, Patient Name, Staff Member, or Action..."
              className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl border border-slate-300 dark:border-slate-700 focus:border-teal-500 focus:ring-2 focus:ring-teal-200 dark:focus:ring-teal-900 outline-hidden"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
              <Filter className="w-3.5 h-3.5" />
              <span>Role:</span>
              <select
                value={roleFilter}
                onChange={e => setRoleFilter(e.target.value as any)}
                className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-hidden"
              >
                <option value="all">All Roles</option>
                <option value="doctor">Doctor Only</option>
                <option value="receptionist">Front Desk Staff</option>
              </select>
            </div>

            <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
              <span>Severity:</span>
              <select
                value={severityFilter}
                onChange={e => setSeverityFilter(e.target.value as any)}
                className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-hidden"
              >
                <option value="all">All Events</option>
                <option value="info">Clinical Care</option>
                <option value="security">Security Alerts</option>
              </select>
            </div>
          </div>
        </div>

        {/* Logs Feed */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50/50 dark:bg-slate-950/50">
          {filteredLogs.length === 0 ? (
            <div className="text-center py-12 text-slate-400 dark:text-slate-500">
              <ShieldAlert className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="font-semibold text-sm">No audit records match the current filter</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Audit events are logged automatically upon every clinical action.</p>
            </div>
          ) : (
            filteredLogs.map(log => {
              const isSecurity = log.severity === 'security' || log.action === 'LOCKOUT_TRIGGERED';
              return (
                <div
                  key={log.id}
                  className={`p-3.5 rounded-2xl border transition-all ${
                    isSecurity
                      ? 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-950 dark:text-rose-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-teal-300 dark:hover:border-teal-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2">
                      {getActionBadge(log.action, log.severity)}
                      <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                        {log.actorName}
                      </span>
                      <span className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded-full ${
                        log.role === 'doctor'
                          ? 'bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300'
                          : 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
                      }`}>
                        {log.role}
                      </span>
                      {log.prn && (
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-teal-700 dark:text-teal-400 font-bold">
                          PRN: {log.prn}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500 font-mono">
                      <span>{log.dateFormatted}</span>
                      <span>•</span>
                      <span className="font-semibold text-slate-600 dark:text-slate-300">{log.timeFormatted}</span>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {log.details}
                  </p>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-100 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>Immutable Append-Only Clinical Log • Cryptographically Guarded</span>
          </div>
          <span className="font-mono font-medium">Showing {filteredLogs.length} of {logs.length} events</span>
        </div>
      </div>
    </div>
  );
};
