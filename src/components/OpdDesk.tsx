import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { 
  Heart, 
  Search, 
  ArrowRight, 
  Clock, 
  Check, 
  Send,
  CheckCircle2,
  Stethoscope,
  FileSpreadsheet,
  Eye
} from 'lucide-react';
import { ExportDataModal } from './ExportDataModal';
import { pushEventToGoogleSheet } from '../services/googleSheetsSyncService';

const PRESET_BEHAVIOR_TAGS = [
  'Restless / Pacing',
  'Anxious / Apprehensive',
  'Impatient / Hurried',
  'Quiet / Withdrawn',
  'Weeping / Tearful',
  'Irritable / Short-tempered',
  'Talkative / Loquacious',
  'Calm / Cooperative',
  'Confused / Dazed',
  'Suspicious / Guarded',
  'Depressed / Melancholic',
  'Polite / Mild'
];

export const OpdDesk: React.FC = () => {
  const { 
    visits, 
    patients, 
    currentVisit, 
    updateCurrentVisitVitals, 
    updateCurrentVisit,
    updateVisit,
    createOpdVisit, 
    setCurrentVisitId, 
    setSelectedPatientId,
    setActiveTab, 
  } = useClinic();
  const { user, isDoctor, isReceptionist } = useAuth();

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [saveToast, setSaveToast] = useState(false);
  const [dispatchToast, setDispatchToast] = useState<string | null>(null);

  const activeVisit = currentVisit || visits[0];
  const activePatient = patients.find(p => p.id === activeVisit?.patientId);

  const vitals = activeVisit?.vitals || {
    heightCm: '',
    weightKg: '',
    bmi: '',
    pulseBpm: '',
    bpSys: '',
    bpDia: '',
    rrBpm: '',
    spo2Pct: '',
    bslR: '',
    caseBeforeTaking: '',
    patientBehavior: '',
    consent: true,
    opdCasePaper: true,
    video: false,
    refBy: '',
    refTo: '',
  };

  const handleHeightChange = (val: string) => {
    const ht = val ? Number(val) : '';
    const wt = vitals.weightKg ? Number(vitals.weightKg) : 0;
    let newBmi: number | '' = '';
    if (ht && wt && ht > 0) {
      const heightInM = Number(ht) / 100;
      newBmi = Number((wt / (heightInM * heightInM)).toFixed(1));
    }
    updateCurrentVisitVitals({ heightCm: ht, bmi: newBmi });
  };

  const handleWeightChange = (val: string) => {
    const wt = val ? Number(val) : '';
    const ht = vitals.heightCm ? Number(vitals.heightCm) : 0;
    let newBmi: number | '' = '';
    if (ht && wt && ht > 0) {
      const heightInM = ht / 100;
      newBmi = Number((Number(wt) / (heightInM * heightInM)).toFixed(1));
    }
    updateCurrentVisitVitals({ weightKg: wt, bmi: newBmi });
  };

  const handleToggleBehaviorTag = (tag: string) => {
    const raw = vitals.patientBehavior || '';
    const current = raw.split(',').map(s => s.trim()).filter(Boolean);
    const exists = current.includes(tag);
    let updated: string[];
    if (exists) {
      updated = current.filter(t => t !== tag);
    } else {
      updated = [...current, tag];
    }
    updateCurrentVisitVitals({ patientBehavior: updated.join(', ') });
  };

  const handleSaveOpd = (proceedToCase = false) => {
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 2500);

    // Push OPD vitals & pre-case triage demeanor to Google Sheets smart upsert
    if (activeVisit) {
      const pat = activePatient;
      const cleanFullName = pat 
        ? [pat.title, pat.firstName, pat.middleName, pat.surname].filter(Boolean).map(s => String(s).trim()).join(' ')
        : (activeVisit.prn || 'Patient');
      const visitNum = activeVisit.visitNo || 1;
      const isNew = visitNum <= 1 || activeVisit.isNewPatient === true;
      const visitTypeStr = isNew ? 'New Client' : `Follow-up (Visit #${visitNum})`;

      pushEventToGoogleSheet('consultation', {
        prn: activeVisit.prn || pat?.prn || '',
        fullName: cleanFullName,
        patientName: cleanFullName,
        age: pat?.age || '-',
        gender: pat?.gender || '-',
        phone: pat?.phone || '-',
        city: pat?.city || '-',
        opdNo: activeVisit.opdNo || '',
        dateTime: `${activeVisit.date} ${activeVisit.time}`,
        visitType: visitTypeStr,
        isNewClient: isNew,
        visitNo: visitNum,
        vitals: activeVisit.vitals,
        patientBehavior: activeVisit.vitals?.patientBehavior || '',
        caseBeforeTaking: activeVisit.vitals?.caseBeforeTaking || '',
        feesCharged: activeVisit.feesCharged !== undefined ? activeVisit.feesCharged : 600
      }, user?.clinicCode, user?.email);
    }

    if (proceedToCase) {
      if (isDoctor) {
        if (activeVisit) {
          updateCurrentVisit({ status: 'In Consultation' });
        }
        setActiveTab('casepaper');
      } else {
        if (activeVisit) {
          updateCurrentVisit({ status: 'Waiting' });
        }
        const patName = activePatient 
          ? [activePatient.title, activePatient.firstName, activePatient.surname].filter(Boolean).map(s => String(s).trim()).join(' ')
          : 'Patient';
        setDispatchToast(`Token #${activeVisit?.opdNo || '1'} (${patName}) sent to Doctor queue.`);
        setTimeout(() => setDispatchToast(null), 4000);
      }
    }
  };

  const getBmiCategory = (bmiVal: number | '') => {
    if (!bmiVal) return { label: 'Normal', color: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300' };
    if (bmiVal < 18.5) return { label: 'Underweight', color: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border-amber-200 dark:border-amber-800/60' };
    if (bmiVal <= 24.9) return { label: 'Normal (Ideal)', color: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60' };
    if (bmiVal <= 29.9) return { label: 'Overweight', color: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border-amber-200 dark:border-amber-800/60' };
    return { label: 'High', color: 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-400 border-rose-200 dark:border-rose-800/60' };
  };

  const filteredPatients = patientSearch.trim()
    ? patients.filter(
        p =>
          p.prn.toLowerCase().includes(patientSearch.toLowerCase()) ||
          `${p.firstName} ${p.surname}`.toLowerCase().includes(patientSearch.toLowerCase()) ||
          p.phone.includes(patientSearch)
      )
    : [];

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-4">
      {/* Notifications */}
      {dispatchToast && (
        <div className="animate-toast bg-teal-900 dark:bg-teal-800 text-white px-4 py-2.5 rounded-lg shadow-sm flex items-center justify-between text-xs font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{dispatchToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setDispatchToast(null)}
            className="text-slate-300 hover:text-white px-2 py-0.5 rounded cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {saveToast && (
        <div className="animate-toast bg-emerald-800 dark:bg-emerald-700 text-white px-4 py-2 rounded-lg shadow-sm flex items-center gap-2 text-xs font-medium">
          <Check className="w-4 h-4" />
          <span>Vitals record saved successfully.</span>
        </div>
      )}

      {/* Main OPD Intake Form */}
      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs relative transition-colors">
        {/* Header */}
        <div className="bg-slate-50 dark:bg-slate-800/80 px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 rounded-t-lg">
          <div className="flex items-center gap-2.5">
            <Stethoscope className="w-4 h-4 text-teal-800 dark:text-teal-400" />
            <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              OPD Patient Triage & Vitals
            </h2>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono text-slate-500 dark:text-slate-400">
            <span>Date: <strong className="text-slate-800 dark:text-slate-200">{activeVisit?.date || 'Today'}</strong></span>
            <span>Time: <strong className="text-slate-800 dark:text-slate-200">{activeVisit?.time || '--:--'}</strong></span>
            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              className="px-2.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-teal-800 dark:text-teal-300 rounded-md font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
              title="Export Today or Custom Date OPD / Client records to Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Export Sheet</span>
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Patient Quick Selector & OPD Token */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors">
            <div className="md:col-span-7 relative">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Select / Search Patient
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  type="text"
                  placeholder="Search registered patients by name, phone or PRN..."
                  value={patientSearch}
                  onChange={e => setPatientSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 rounded-md border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden font-medium placeholder-slate-400 dark:placeholder-slate-500"
                />
              </div>

              {patientSearch.trim() && filteredPatients.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xl z-50 max-h-56 overflow-y-auto">
                  {filteredPatients.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        createOpdVisit(p.id);
                        setPatientSearch('');
                      }}
                      className="w-full p-2.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 flex justify-between cursor-pointer"
                    >
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {p.title} {p.firstName} {p.surname}
                      </span>
                      <span className="font-mono text-teal-800 dark:text-teal-400 text-[11px]">{p.prn}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="md:col-span-5 flex items-center gap-3">
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Token No.</label>
                <div className="py-1.5 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono font-bold text-xs text-teal-900 dark:text-teal-300 rounded-md">
                  {activeVisit?.opdNo || 'OPD-1'}
                </div>
              </div>
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Status</label>
                <div className="py-1.5 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 rounded-md">
                  {activeVisit?.status || 'Waiting'}
                </div>
              </div>
            </div>
          </div>

          {/* Active Patient Dossier */}
          <div className="bg-slate-50/60 dark:bg-slate-800/40 p-4 rounded-lg border border-slate-200 dark:border-slate-700/60 grid grid-cols-2 md:grid-cols-12 gap-3 text-xs transition-colors">
            <div className="col-span-2 md:col-span-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">PRN Number</div>
              <div className="font-mono font-bold text-teal-900 dark:text-teal-300 mt-0.5">{activePatient?.prn || '---'}</div>
            </div>

            <div className="col-span-2 md:col-span-5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Patient Full Name</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                {activePatient ? `${activePatient.title} ${activePatient.firstName} ${activePatient.middleName || ''} ${activePatient.surname}`.trim() : 'Patient Record'}
              </div>
            </div>

            <div className="col-span-1 md:col-span-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Age & Gender</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                {activePatient?.age ? `${activePatient.age}y / ${activePatient.gender?.charAt(0) || 'M'}` : '—'}
              </div>
            </div>

            <div className="col-span-1 md:col-span-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Contact</div>
              <div className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">{activePatient?.phone || '—'}</div>
            </div>
          </div>

          {/* Vitals Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                  Patient Vitals & Baseline Measurements
                </span>
              </div>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">Standard clinical examination</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {/* Height */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Height</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">cm</span>
                </div>
                <input
                  type="number"
                  value={vitals.heightCm || ''}
                  onChange={e => handleHeightChange(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-sm"
                />
              </div>

              {/* Weight */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Weight</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">kg</span>
                </div>
                <input
                  type="number"
                  value={vitals.weightKg || ''}
                  onChange={e => handleWeightChange(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-sm"
                />
              </div>

              {/* BMI */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Body Mass Index</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">BMI</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 py-1.5 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                    {vitals.bmi || '—'}
                  </div>
                  {vitals.bmi && (
                    <span className={`px-2 py-1 rounded-lg text-[10px] font-semibold border ${getBmiCategory(vitals.bmi).color}`}>
                      {getBmiCategory(vitals.bmi).label}
                    </span>
                  )}
                </div>
              </div>

              {/* Pulse */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Pulse Rate</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">bpm</span>
                </div>
                <input
                  type="number"
                  value={vitals.pulseBpm || ''}
                  onChange={e => updateCurrentVisitVitals({ pulseBpm: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-sm"
                />
              </div>

              {/* Blood Pressure (Sys/Dia) */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Blood Pressure</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">mmHg</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    value={vitals.bpSys || ''}
                    onChange={e => updateCurrentVisitVitals({ bpSys: e.target.value ? Number(e.target.value) : '' })}
                    className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-center text-sm"
                  />
                  <span className="text-slate-400 dark:text-slate-500 font-bold">/</span>
                  <input
                    type="number"
                    value={vitals.bpDia || ''}
                    onChange={e => updateCurrentVisitVitals({ bpDia: e.target.value ? Number(e.target.value) : '' })}
                    className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-center text-sm"
                  />
                </div>
              </div>

              {/* Respiratory Rate */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Resp. Rate</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">rr/m</span>
                </div>
                <input
                  type="number"
                  value={vitals.rrBpm || ''}
                  onChange={e => updateCurrentVisitVitals({ rrBpm: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-sm"
                />
              </div>

              {/* SpO2 */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">SpO2 Oxygen</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">%</span>
                </div>
                <input
                  type="number"
                  value={vitals.spo2Pct || ''}
                  onChange={e => updateCurrentVisitVitals({ spo2Pct: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-sm"
                />
              </div>

              {/* Random Blood Sugar */}
              <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15 transition-all">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Blood Sugar (R)</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">mg/dL</span>
                </div>
                <input
                  type="number"
                  value={vitals.bslR || ''}
                  onChange={e => updateCurrentVisitVitals({ bslR: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg outline-hidden font-mono font-semibold text-sm"
                />
              </div>
            </div>
          </div>

          {/* Patient Demeanor & Triage Observation (Before Case Taking - Organon §84 / §90) */}
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2 gap-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                  Patient Demeanor & Triage Observation (Before Case Taking)
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60">
                  Organon §84 / §90
                </span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Receptionist / Waiting-Room Observation
              </span>
            </div>

            <div className="bg-slate-50/80 dark:bg-slate-800/50 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 space-y-3">
              {/* Quick Demeanor Chips */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Observed Waiting-Room Demeanor & State of Mind (Select quick tags or type below)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_BEHAVIOR_TAGS.map(tag => {
                    const isSelected = (vitals.patientBehavior || '')
                      .split(',')
                      .map(s => s.trim())
                      .includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleToggleBehaviorTag(tag)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer border ${
                          isSelected
                            ? 'bg-teal-800 text-white border-teal-800 shadow-2xs dark:bg-teal-700 dark:border-teal-700 font-semibold'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-600/50 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isSelected && <span className="mr-1 font-bold">✓</span>}
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tag text input and pre-case triage observation */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Behavior Tags (Comma-separated)
                  </label>
                  <input
                    type="text"
                    value={vitals.patientBehavior || ''}
                    onChange={e => updateCurrentVisitVitals({ patientBehavior: e.target.value })}
                    placeholder="e.g. Restless / Pacing, Anxious, Impatient"
                    className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg text-xs outline-hidden focus:border-teal-700 dark:focus:border-teal-500"
                  />
                </div>

                <div className="md:col-span-7">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Receptionist Triage Observation & Notes (Before Doctor Consultation)
                  </label>
                  <textarea
                    rows={2}
                    value={vitals.caseBeforeTaking || ''}
                    onChange={e => updateCurrentVisitVitals({ caseBeforeTaking: e.target.value })}
                    placeholder="e.g. Patient appeared visibly distressed, continuously pacing in the waiting area, repeatedly checking watch, came with worried spouse..."
                    className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg text-xs outline-hidden focus:border-teal-700 dark:focus:border-teal-500 resize-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Action Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isReceptionist ? 'Reception Desk: Intake details will be queued for the attending doctor.' : 'Doctor Desk: Record vitals or proceed to clinical consultation.'}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveOpd(false)}
                className="min-h-[42px] px-4 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-md text-xs font-semibold transition-colors cursor-pointer text-center"
              >
                Save Vitals
              </button>

              {isReceptionist ? (
                <button
                  type="button"
                  onClick={() => handleSaveOpd(true)}
                  className="min-h-[42px] px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send to Doctor Queue</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSaveOpd(true)}
                  className="min-h-[42px] px-4 py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span>Proceed to Consultation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* OPD Queue List */}
      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors">
        <div className="bg-slate-50 dark:bg-slate-800/80 px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-xs">Today's Patient Queue ({visits.length})</h3>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Active OPD Tracking</span>
        </div>

        <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
          <table className="w-full text-left text-xs border-collapse min-w-[640px]">
            <thead>
              <tr className="bg-slate-50/50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider">
                <th className="py-2.5 px-3">Token</th>
                <th className="py-2.5 px-3">PRN</th>
                <th className="py-2.5 px-3">Patient Name</th>
                <th className="py-2.5 px-3">Time</th>
                <th className="py-2.5 px-3">Vitals</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visits.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400 dark:text-slate-500 text-xs">
                    No active patients in today's queue. Select a registered patient or click "New Patient Registration" to begin.
                  </td>
                </tr>
              ) : (
                visits.map(v => {
                const pat = patients.find(p => p.id === v.patientId);
                const isSelected = v.id === activeVisit?.id;

                return (
                  <tr
                    key={v.id}
                    className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${isSelected ? 'bg-slate-50/80 dark:bg-slate-800/70 font-medium' : ''}`}
                  >
                    <td className="py-2.5 px-3 font-mono font-bold text-teal-800 dark:text-teal-400">{v.opdNo}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400 text-[11px]">{v.prn}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {pat ? `${pat.title} ${pat.firstName} ${pat.surname}` : 'Patient'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 font-mono text-[11px]">{v.time}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      {v.vitals.bpSys ? `BP ${v.vitals.bpSys}/${v.vitals.bpDia}` : 'BP --'} • {v.vitals.pulseBpm ? `${v.vitals.pulseBpm} bpm` : 'P --'}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="relative inline-flex items-center">
                        <select
                          value={v.status}
                          onChange={(e) => {
                            e.stopPropagation();
                            const nextStatus = e.target.value as 'Waiting' | 'In Consultation' | 'Completed';
                            updateVisit(v.id, { status: nextStatus });
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={`appearance-none pl-5 pr-5 py-1 rounded-full text-[10px] font-bold cursor-pointer transition-all outline-hidden border ${
                            v.status === 'Completed'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60 hover:border-emerald-400'
                              : v.status === 'In Consultation'
                              ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800/60 hover:border-teal-400'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:border-amber-400'
                          }`}
                          title="Click to triage or change status directly"
                        >
                          <option value="Waiting">Waiting</option>
                          <option value="In Consultation">In Consultation</option>
                          <option value="Completed">Completed</option>
                        </select>
                        <span
                          className={`absolute left-2 w-1.5 h-1.5 rounded-full pointer-events-none ${
                            v.status === 'Completed'
                              ? 'bg-emerald-600 dark:bg-emerald-400'
                              : v.status === 'In Consultation'
                              ? 'bg-teal-600 dark:bg-teal-400 animate-pulse'
                              : 'bg-amber-500 dark:bg-amber-400'
                          }`}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {isDoctor ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentVisitId(v.id);
                            setSelectedPatientId(v.patientId);
                            updateCurrentVisit({ status: 'In Consultation' });
                            setActiveTab('casepaper');
                          }}
                          className="px-2.5 py-1 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded text-xs font-semibold cursor-pointer inline-flex items-center gap-1 transition-colors"
                        >
                          <span>Consult</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentVisitId(v.id);
                            setSelectedPatientId(v.patientId);
                          }}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-transparent dark:border-slate-700 rounded text-xs font-medium cursor-pointer transition-colors"
                        >
                          Select
                        </button>
                      )}
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Export Records Modal */}
      <ExportDataModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        defaultPreset="today"
      />
    </div>
  );
};
