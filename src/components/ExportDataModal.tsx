import React, { useState, useMemo } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { 
  X, 
  Download, 
  FileSpreadsheet, 
  Calendar, 
  Clock, 
  Users, 
  Check, 
  Filter
} from 'lucide-react';
import { formatAge } from '../utils/age';
import { formatFullName } from '../utils/names';

interface ExportDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultPreset?: 'today' | 'custom' | 'all';
}

export const ExportDataModal: React.FC<ExportDataModalProps> = ({
  isOpen,
  onClose,
  defaultPreset = 'today',
}) => {
  const { patients, visits } = useClinic();
  const { user } = useAuth();

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [datePreset, setDatePreset] = useState<'today' | 'yesterday' | 'last7' | 'thisMonth' | 'custom' | 'all'>(defaultPreset);
  const [startDate, setStartDate] = useState<string>(todayStr);
  const [endDate, setEndDate] = useState<string>(todayStr);
  const [exportScope, setExportScope] = useState<'clients' | 'opd' | 'both'>('clients');

  // Handle Preset Selection
  const applyPreset = (preset: 'today' | 'yesterday' | 'last7' | 'thisMonth' | 'custom' | 'all') => {
    setDatePreset(preset);
    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (preset === 'yesterday') {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yStr = y.toISOString().slice(0, 10);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === 'last7') {
      const past = new Date();
      past.setDate(past.getDate() - 6);
      setStartDate(past.toISOString().slice(0, 10));
      setEndDate(today);
    } else if (preset === 'thisMonth') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
      setStartDate(firstDay);
      setEndDate(today);
    } else if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    }
  };

  // Normalize date comparison helper
  const isDateInRange = (dateStr?: string) => {
    if (datePreset === 'all' || (!startDate && !endDate)) return true;
    if (!dateStr) return false;

    // Standardize DD-MM-YY or YYYY-MM-DD
    let formatted = dateStr.trim();
    if (/^\d{2}-\d{2}-\d{2}$/.test(formatted)) {
      const [d, m, y] = formatted.split('-');
      formatted = `20${y}-${m}-${d}`;
    }

    if (startDate && formatted < startDate) return false;
    if (endDate && formatted > endDate) return false;
    return true;
  };

  // Filter Matching OPD Visits
  const matchingVisits = useMemo(() => {
    if (datePreset === 'all') return visits;
    return visits.filter(v => isDateInRange(v.date));
  }, [visits, datePreset, startDate, endDate]);

  // Filter Matching Clients
  const matchingPatients = useMemo(() => {
    if (datePreset === 'all') return patients;

    return patients.filter(p => {
      // Direct registration date match
      if (isDateInRange(p.registeredDate)) return true;

      // Or visited within this date range
      const patientVisits = visits.filter(v => v.patientId === p.id);
      return patientVisits.some(v => isDateInRange(v.date));
    });
  }, [patients, visits, datePreset, startDate, endDate]);

  if (!isOpen) return null;

  // Execute CSV Generation & Browser Download
  const handleExport = () => {
    const sanitize = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    let csvContent = '';
    let fileName = `Homeo_Export_${datePreset}_${startDate || 'all'}`;

    if (exportScope === 'clients' || exportScope === 'both') {
      const clientHeaders = [
        'PRN NO',
        'Patient ID',
        'Registration Date',
        'Patient Full Name',
        'Gender',
        'Age',
        'Mobile / Phone',
        'City',
        'Full Address',
        'Total Lifetime Visits',
        'Latest Visit Date',
        'Chief Complaints (Summary)',
        'Prescribed Remedies & Potency',
        'Total Fees Paid (INR)',
        'Referring Doctor / Source'
      ];

      const clientRows = matchingPatients.map(p => {
        const pVisits = visits.filter(v => v.patientId === p.id);
        const complaints = Array.from(new Set(pVisits.map(v => v.caseHistory?.chiefComplaints).filter(Boolean))).join(' | ');
        const remedies = Array.from(
          new Set(pVisits.flatMap(v => v.prescriptions || []).map(rx => `${rx.medicineName} ${rx.potency}`).filter(Boolean))
        ).join(', ');
        const fees = pVisits.reduce((acc, v) => acc + (Number(v.feesCharged) || 0), 0);
        const fullAddr = [p.houseNo, p.streetBuilding, p.villageArea, p.city, p.state].filter(Boolean).join(', ') || p.address || '';
        const latestDate = pVisits[0]?.date || p.registeredDate || '-';

        return [
          sanitize(p.prn),
          sanitize(p.hpId || '-'),
          sanitize(p.registeredDate || '-'),
          sanitize(formatFullName(p)),
          sanitize(p.gender),
          sanitize(formatAge(p) || '-'),
          sanitize(p.phone || '-'),
          sanitize(p.city || '-'),
          sanitize(fullAddr),
          sanitize(pVisits.length),
          sanitize(latestDate),
          sanitize(complaints || '-'),
          sanitize(remedies || '-'),
          sanitize(fees),
          sanitize(p.refByDoctor || 'Self')
        ].join(',');
      });

      csvContent += [clientHeaders.join(','), ...clientRows].join('\n');
      fileName = `Master_Clients_${datePreset === 'today' ? todayStr : `${startDate || 'start'}_to_${endDate || 'end'}`}.csv`;
    }

    if (exportScope === 'opd') {
      const opdHeaders = [
        'Date',
        'Time',
        'OPD Token No',
        'PRN NO',
        'Patient Name',
        'Age / Gender',
        'Mobile',
        'Status',
        'Weight (kg)',
        'BP (Sys/Dia)',
        'Pulse (bpm)',
        'Chief Complaint',
        'Prescribed Remedy',
        'Dosage / Instructions',
        'Fees (INR)'
      ];

      const opdRows = matchingVisits.map(v => {
        const p = patients.find(pat => pat.id === v.patientId);
        const fullName = p ? formatFullName({ title: p.title, firstName: p.firstName, surname: p.surname }) : 'Patient';
        const bp = v.vitals?.bpSys && v.vitals?.bpDia ? `${v.vitals.bpSys}/${v.vitals.bpDia}` : '-';
        const rxName = v.prescriptions && v.prescriptions.length > 0
          ? v.prescriptions.map(rx => `${rx.medicineName} ${rx.potency}`).join(', ')
          : '-';
        const dosage = v.prescriptions && v.prescriptions.length > 0
          ? v.prescriptions.map(rx => rx.dosage).filter(Boolean).join(' | ')
          : '-';

        return [
          sanitize(v.date),
          sanitize(v.time),
          sanitize(v.opdNo),
          sanitize(v.prn || p?.prn || '-'),
          sanitize(fullName),
          sanitize(`${(p && formatAge(p)) || '-'} / ${p?.gender || '-'}`),
          sanitize(p?.phone || '-'),
          sanitize(v.status),
          sanitize(v.vitals?.weightKg || '-'),
          sanitize(bp),
          sanitize(v.vitals?.pulseBpm || '-'),
          sanitize(v.caseHistory?.chiefComplaints || '-'),
          sanitize(rxName),
          sanitize(dosage),
          sanitize(v.feesCharged || 0)
        ].join(',');
      });

      csvContent = [opdHeaders.join(','), ...opdRows].join('\n');
      fileName = `OPD_Register_${datePreset === 'today' ? todayStr : `${startDate || 'start'}_to_${endDate || 'end'}`}.csv`;
    }

    // Prepend UTF-8 BOM so Microsoft Excel automatically recognizes UTF-8 formatting
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-modal-backdrop">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden animate-modal-dialog">
        {/* Header */}
        <div className="bg-teal-800 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-teal-200" />
            <div>
              <h3 className="font-bold text-sm tracking-wide">Export Records to Excel / CSV</h3>
              <p className="text-[11px] text-teal-100/80">Download client master data or daily OPD register</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-teal-200 hover:text-white p-1 rounded-lg hover:bg-teal-700/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Export Type Selection */}
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5 uppercase text-[10px] tracking-wider">
              Data Scope
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setExportScope('clients')}
                className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer flex items-center gap-2 ${
                  exportScope === 'clients'
                    ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-300 font-bold'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Users className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <div>
                  <div className="text-xs">Client Master Data</div>
                  <div className="text-[10px] text-slate-500 font-normal">PRN, Contacts, Medical History</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setExportScope('opd')}
                className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer flex items-center gap-2 ${
                  exportScope === 'opd'
                    ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-300 font-bold'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Calendar className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <div>
                  <div className="text-xs">Daily OPD Register</div>
                  <div className="text-[10px] text-slate-500 font-normal">Tokens, Vitals, Prescriptions</div>
                </div>
              </button>
            </div>
          </div>

          {/* Quick Date Range Presets */}
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5 uppercase text-[10px] tracking-wider">
              Date Filter
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'today', label: '⚡ Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: 'last7', label: 'Last 7 Days' },
                { id: 'thisMonth', label: 'This Month' },
                { id: 'custom', label: '📅 Custom Range' },
                { id: 'all', label: '🌐 All Time' },
              ].map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all border ${
                    datePreset === preset.id
                      ? 'bg-teal-800 text-white border-teal-800 shadow-2xs'
                      : 'bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Date Pickers */}
          {datePreset !== 'all' && (
            <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  From Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={e => {
                    setStartDate(e.target.value);
                    setDatePreset('custom');
                  }}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-teal-700"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  To Date
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={e => {
                    setEndDate(e.target.value);
                    setDatePreset('custom');
                  }}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-teal-700"
                />
              </div>
            </div>
          )}

          {/* Record Count Preview */}
          <div className="bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-900/60 p-3 rounded-xl flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span className="text-slate-700 dark:text-slate-300">
                Ready to export:
              </span>
            </div>
            <span className="font-mono font-bold text-teal-900 dark:text-teal-300 text-sm">
              {exportScope === 'opd' ? `${matchingVisits.length} OPD visits` : `${matchingPatients.length} Client records`}
            </span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-slate-50 dark:bg-slate-800/80 px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer transition-colors"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleExport}
            className="px-5 py-2 rounded-lg bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>Download Excel Sheet (.csv)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
