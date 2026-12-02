import React, { useEffect, useState } from 'react';
import { findPatients } from '../utils/patientSearch';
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
  Eye,
  AlertTriangle
} from 'lucide-react';
import { ExportDataModal } from './ExportDataModal';
import { PatientAvatar } from './PatientAvatar';
import { formatAgeShort } from '../utils/age';
import { formatFullName } from '../utils/names';
import { CASE_BEFORE_TAKING_MAX, VITALS_RANGE, allowNumberKey, calcBmi, caseBeforeTakingProblem, isCleanNumber, liveVitalsErrors, missingFields, validateVitals, vitalsSummary, type VitalsErrors, type VitalsField } from '../utils/vitals';
import { openVisitToday, todaysQueue } from '../utils/opdQueue';

export const OpdDesk: React.FC = () => {
  const { 
    visits, 
    patients, 
    currentVisitId,
    updateCurrentVisitVitals, 
    updateCurrentVisit,
    updateVisit,
    createOpdVisit, 
    setCurrentVisitId, 
    setSelectedPatientId,
    setActiveTab, 
    syncStatus,
    syncError,
    retrySync,
    savedTick,
    isVisitSaved,
  } = useClinic();
  const { user, isDoctor, isReceptionist } = useAuth();

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [saveToast, setSaveToast] = useState(false);
  // The front desk's "sent to the doctor" message follows the database: it says Saving until the visit is
  // stored, and only then says Sent. A failed save is shown here too, with a Retry.
  const [dispatch, setDispatch] = useState<{ visitId: string; label: string; phase: 'saving' | 'sent' | 'failed' } | null>(null);

  useEffect(() => {
    if (!dispatch || dispatch.phase !== 'saving') return;
    if (isVisitSaved(dispatch.visitId)) setDispatch({ ...dispatch, phase: 'sent' });
    else if (syncStatus === 'error') setDispatch({ ...dispatch, phase: 'failed' });
  }, [dispatch, savedTick, syncStatus, visits, patients, isVisitSaved]);

  useEffect(() => {
    if (dispatch?.phase === 'saving') {
      const t = setTimeout(() => setDispatch(d => (d && d.phase === 'saving' ? { ...d, phase: 'failed' } : d)), 20000);
      return () => clearTimeout(t);
    }
    if (dispatch?.phase === 'sent') {
      const t = setTimeout(() => setDispatch(null), 4000);
      return () => clearTimeout(t);
    }
  }, [dispatch]);

  // Only the visit someone actually picked. Falling back to the newest visit showed a patient whose
  // vitals could not be saved, so whatever was typed was silently lost.
  const activeVisit = currentVisitId ? visits.find(v => v.id === currentVisitId) : undefined;
  const queue = todaysQueue(visits);
  const activePatient = patients.find(p => p.id === activeVisit?.patientId);

  // Vitals are compulsory. After a failed Save or Proceed, `showErrors` is on and each wrong field
  // turns red with its message; they clear live as the receptionist fixes them.
  const [showErrors, setShowErrors] = useState(false);
  const [summaryNote, setSummaryNote] = useState('');
  // A different patient's visit starts with a clean form (no red boxes carried over).
  useEffect(() => { setShowErrors(false); setSummaryNote(''); }, [activeVisit?.id]);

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

  // Before Save: only impossible numbers already typed. After a failed Save: every missing or wrong box.
  const vitalErrors: VitalsErrors = showErrors ? validateVitals(vitals) : liveVitalsErrors(vitals);
  const errOf = (f: VitalsField) => vitalErrors[f];
  const card = (f: VitalsField | VitalsField[]) => {
    const bad = (Array.isArray(f) ? f : [f]).some(x => vitalErrors[x]);
    return `bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-xl border transition-all ${bad
      ? 'border-rose-600 dark:border-rose-500 ring-1 ring-rose-600/50'
      : 'border-slate-200/80 dark:border-slate-700/70 focus-within:border-teal-700 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-700/15'}`;
  };
  const inputBase = 'vital-number bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border rounded-lg outline-hidden font-mono font-semibold text-sm';
  const inputCls = (f: VitalsField, extra = 'w-full px-2.5 py-1.5') =>
    `${extra} ${inputBase} ${errOf(f) ? 'border-rose-600 dark:border-rose-500' : 'border-slate-200 dark:border-slate-700'}`;
  const a11y = (f: VitalsField) => {
    const isRequired = f !== 'bslR';
    return { id: `vit-${f}`, required: isRequired, 'aria-required': isRequired, 'aria-invalid': Boolean(errOf(f)), 'aria-describedby': errOf(f) ? `vit-${f}-error` : undefined };
  };
  const Err: React.FC<{ f: VitalsField }> = ({ f }) => errOf(f)
    ? <p id={`vit-${f}-error`} className="mt-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400">{errOf(f)}</p> : null;
  // Number boxes take digits only; height and weight also allow a decimal point. Letters, signs and
  // messy pastes are refused, and the mouse wheel cannot nudge a value by accident.
  const numberGuards = (decimal: boolean) => ({
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!allowNumberKey(e.key, decimal, e.ctrlKey || e.metaKey || e.altKey)) e.preventDefault();
    },
    onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => {
      if (!isCleanNumber(e.clipboardData.getData('text'), decimal)) e.preventDefault();
    },
    onWheel: (e: React.WheelEvent<HTMLInputElement>) => e.currentTarget.blur(),
  });
  const rangeProps = (f: keyof typeof VITALS_RANGE) => ({ min: VITALS_RANGE[f][0], max: VITALS_RANGE[f][1], inputMode: 'decimal' as const });

  const handleHeightChange = (val: string) => {
    const ht = val ? Number(val) : '';
    updateCurrentVisitVitals({ heightCm: ht, bmi: calcBmi(ht, vitals.weightKg) });
  };

  const handleWeightChange = (val: string) => {
    const wt = val ? Number(val) : '';
    updateCurrentVisitVitals({ weightKg: wt, bmi: calcBmi(vitals.heightCm, wt) });
  };

  const handleSaveOpd = (proceedToCase = false) => {
    // Every vital is compulsory: nothing is saved, and nobody moves on, until all are filled in.
    const problems = validateVitals({ ...vitals, bmi: calcBmi(vitals.heightCm, vitals.weightKg) });
    const bad = missingFields(problems);
    if (bad.length) {
      setShowErrors(true);
      setSummaryNote(vitalsSummary(problems));
      const first = document.getElementById(`vit-${bad[0] === 'bmi' ? 'heightCm' : bad[0]}`);
      first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      first?.focus({ preventScroll: true });
      return;
    }
    setShowErrors(false);
    setSummaryNote('');
    if (activeVisit && vitals.bmi !== calcBmi(vitals.heightCm, vitals.weightKg)) {
      updateCurrentVisitVitals({ bmi: calcBmi(vitals.heightCm, vitals.weightKg) });
    }
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 2500);

    // (The Google Sheet copy is made by the server from the saved visit; nothing to send from here.)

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
          ? formatFullName({ title: activePatient.title, firstName: activePatient.firstName, surname: activePatient.surname })
          : 'Patient';
        if (activeVisit) setDispatch({ visitId: activeVisit.id, label: `Token #${activeVisit.opdNo || '1'} (${patName})`, phase: 'saving' });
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

  // Spelling mistakes allowed; best match first (exact PRN on top).
  const filteredPatients = findPatients(patients, patientSearch, 30).map(h => h.patient);

  return (
    <div className="app-page space-y-4">
      {/* Notifications */}
      {dispatch && (
        <div
          role={dispatch.phase === 'failed' ? 'alert' : 'status'}
          className={`animate-toast text-white px-4 py-2.5 rounded-lg shadow-sm flex items-center justify-between gap-3 text-xs font-medium ${dispatch.phase === 'failed' ? 'bg-rose-800 dark:bg-rose-800' : 'bg-teal-900 dark:bg-teal-800'}`}
        >
          <div className="flex items-center gap-2">
            {dispatch.phase === 'failed'
              ? <AlertTriangle className="w-4 h-4 text-rose-200 shrink-0" />
              : <CheckCircle2 className={`w-4 h-4 shrink-0 ${dispatch.phase === 'sent' ? 'text-emerald-400' : 'text-slate-300'}`} />}
            <span>
              {dispatch.phase === 'saving' && `${dispatch.label}: saving, the doctor will see it once it is saved.`}
              {dispatch.phase === 'sent' && `${dispatch.label} sent to Doctor queue.`}
              {dispatch.phase === 'failed' && `${dispatch.label} is not saved yet, so the doctor cannot see it.${syncError ? ` (${syncError})` : ''} Keep this tab open.`}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {dispatch.phase === 'failed' && (
              <button
                type="button"
                onClick={() => { retrySync(); setDispatch({ ...dispatch, phase: 'saving' }); }}
                className="text-white font-bold px-2 py-0.5 rounded cursor-pointer"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => setDispatch(null)}
              className="text-slate-300 hover:text-white px-2 py-0.5 rounded cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {saveToast && (
        <div className="animate-toast bg-emerald-800 dark:bg-emerald-700 text-white px-4 py-2 rounded-lg shadow-sm flex items-center gap-2 text-xs font-medium">
          <Check className="w-4 h-4" />
          <span>Vitals record saved successfully.</span>
        </div>
      )}

      {/* Wide screens: intake form and today's queue side by side, like the homepage two-column sections */}
      <div className="grid gap-4 min-[1800px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] min-[1800px]:items-start">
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
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-400" />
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
                        // Already in today's queue: open that visit instead of making a second token.
                        const open = openVisitToday(visits, p.id);
                        if (open) {
                          setCurrentVisitId(open.id);
                          setSelectedPatientId(p.id);
                        } else {
                          createOpdVisit(p.id);
                        }
                        setPatientSearch('');
                      }}
                      className="w-full p-2.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 flex justify-between cursor-pointer"
                    >
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatFullName(p)}
                      </span>
                      <span className="flex items-center gap-2">
                        {openVisitToday(visits, p.id) && <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">In today's queue</span>}
                        <span className="font-mono text-teal-800 dark:text-teal-400 text-[11px]">{p.prn}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {patientSearch.trim() && filteredPatients.length === 0 && (
                <div role="status" className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xl z-50 p-3 text-xs text-slate-600 dark:text-slate-300">
                  No registered patient matches "{patientSearch.trim()}". To add someone new, press <strong>New visit</strong> at the top.
                </div>
              )}
            </div>

            <div className="md:col-span-5 flex items-center gap-3">
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Token No.</label>
                <div className="py-1.5 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono font-bold text-xs text-teal-900 dark:text-teal-300 rounded-md">
                  {activeVisit?.opdNo || '—'}
                </div>
              </div>
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Status</label>
                <div className="py-1.5 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 rounded-md">
                  {activeVisit?.status || '—'}
                </div>
              </div>
            </div>
          </div>

          {activeVisit ? (<>
          {/* Active Patient Dossier */}
          <div className="bg-slate-50/60 dark:bg-slate-800/40 p-4 rounded-lg border border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-4 text-xs transition-colors">
            <div className="flex items-center gap-3">
              <PatientAvatar
                photoUrl={activePatient?.photoUrl}
                name={activePatient ? formatFullName({ title: activePatient.title, firstName: activePatient.firstName, surname: activePatient.surname }) : ''}
                size="lg"
              />
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Patient Full Name</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm mt-0.5">
                  {activePatient ? formatFullName(activePatient) : 'Patient Record'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-6">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">PRN Number</div>
                <div className="font-mono font-bold text-teal-900 dark:text-teal-300 mt-0.5">{activePatient?.prn || '---'}</div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Age & Gender</div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  {activePatient && formatAgeShort(activePatient) ? `${formatAgeShort(activePatient)} / ${activePatient.gender?.charAt(0) || 'M'}` : '—'}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Contact</div>
                <div className="font-mono text-slate-700 dark:text-slate-300 mt-0.5">{activePatient?.phone || '—'}</div>
              </div>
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
              <span className="text-[11px] text-slate-400 dark:text-slate-400">Standard clinical examination</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {/* Height */}
              <div className={card('heightCm')}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="vit-heightCm" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Height <span aria-hidden="true" className="text-rose-600">*</span></label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">cm</span>
                </div>
                <input
                  type="number"
                  step={"any"}
                  {...rangeProps('heightCm')}
                  {...a11y('heightCm')}
                  value={vitals.heightCm || ''}
                  {...numberGuards(true)}
                  onChange={e => handleHeightChange(e.target.value)}
                  className={`${inputCls('heightCm', 'w-full px-2.5 py-1.5')}`}
                />
                <Err f="heightCm" />
              </div>

              {/* Weight */}
              <div className={card('weightKg')}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="vit-weightKg" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Weight <span aria-hidden="true" className="text-rose-600">*</span></label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">kg</span>
                </div>
                <input
                  type="number"
                  step={"any"}
                  {...rangeProps('weightKg')}
                  {...a11y('weightKg')}
                  value={vitals.weightKg || ''}
                  {...numberGuards(true)}
                  onChange={e => handleWeightChange(e.target.value)}
                  className={`${inputCls('weightKg', 'w-full px-2.5 py-1.5')}`}
                />
                <Err f="weightKg" />
              </div>

              {/* BMI */}
              <div className={card('bmi')}>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Body Mass Index <span aria-hidden="true" className="text-rose-600">*</span></label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">BMI</span>
                </div>
                <div className="flex items-center gap-2">
                  <div role="status" aria-label="Body mass index, worked out from height and weight" className={`flex-1 py-1.5 px-3 bg-white dark:bg-slate-900 border rounded-lg font-mono font-bold text-sm text-slate-900 dark:text-slate-100 ${errOf('bmi') ? 'border-rose-600 dark:border-rose-500' : 'border-slate-200 dark:border-slate-700'}`}>
                    {calcBmi(vitals.heightCm, vitals.weightKg) || '—'}
                  </div>
                  {calcBmi(vitals.heightCm, vitals.weightKg) !== '' && (
                    <span className={`px-2 py-1 rounded-lg text-[10px] font-semibold border ${getBmiCategory(calcBmi(vitals.heightCm, vitals.weightKg)).color}`}>
                      {getBmiCategory(calcBmi(vitals.heightCm, vitals.weightKg)).label}
                    </span>
                  )}
                </div>
                <Err f="bmi" />
              </div>

              {/* Pulse */}
              <div className={card('pulseBpm')}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="vit-pulseBpm" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Pulse Rate <span aria-hidden="true" className="text-rose-600">*</span></label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">bpm</span>
                </div>
                <input
                  type="number"
                  step={1}
                  {...rangeProps('pulseBpm')}
                  {...a11y('pulseBpm')}
                  value={vitals.pulseBpm || ''}
                  {...numberGuards(false)}
                  onChange={e => updateCurrentVisitVitals({ pulseBpm: e.target.value ? Number(e.target.value) : '' })}
                  className={`${inputCls('pulseBpm', 'w-full px-2.5 py-1.5')}`}
                />
                <Err f="pulseBpm" />
              </div>

              {/* Blood Pressure (Sys/Dia) */}
              <div className={card(['bpSys', 'bpDia'])}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="vit-bpSys" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Blood Pressure <span aria-hidden="true" className="text-rose-600">*</span></label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">mmHg</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step={1}
                    {...rangeProps('bpSys')}
                    {...a11y('bpSys')}
                    value={vitals.bpSys || ''}
                    {...numberGuards(false)}
                    onChange={e => updateCurrentVisitVitals({ bpSys: e.target.value ? Number(e.target.value) : '' })}
                    className={`${inputCls('bpSys', 'w-full px-2 py-1.5')} text-center`}
                  />
                  <span className="text-slate-400 dark:text-slate-400 font-bold">/</span>
                  <input
                    type="number"
                    step={1}
                    {...rangeProps('bpDia')}
                    {...a11y('bpDia')}
                    value={vitals.bpDia || ''}
                    {...numberGuards(false)}
                    onChange={e => updateCurrentVisitVitals({ bpDia: e.target.value ? Number(e.target.value) : '' })}
                    className={`${inputCls('bpDia', 'w-full px-2 py-1.5')} text-center`}
                  />
                </div>
                <Err f="bpSys" />
                <Err f="bpDia" />
              </div>

              {/* Respiratory Rate */}
              <div className={card('rrBpm')}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="vit-rrBpm" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Resp. Rate <span aria-hidden="true" className="text-rose-600">*</span></label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">rr/m</span>
                </div>
                <input
                  type="number"
                  step={1}
                  {...rangeProps('rrBpm')}
                  {...a11y('rrBpm')}
                  value={vitals.rrBpm || ''}
                  {...numberGuards(false)}
                  onChange={e => updateCurrentVisitVitals({ rrBpm: e.target.value ? Number(e.target.value) : '' })}
                  className={`${inputCls('rrBpm', 'w-full px-2.5 py-1.5')}`}
                />
                <Err f="rrBpm" />
              </div>

              {/* SpO2 */}
              <div className={card('spo2Pct')}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="vit-spo2Pct" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">SpO2 Oxygen <span aria-hidden="true" className="text-rose-600">*</span></label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">%</span>
                </div>
                <input
                  type="number"
                  step={1}
                  {...rangeProps('spo2Pct')}
                  {...a11y('spo2Pct')}
                  value={vitals.spo2Pct || ''}
                  {...numberGuards(false)}
                  onChange={e => updateCurrentVisitVitals({ spo2Pct: e.target.value ? Number(e.target.value) : '' })}
                  className={`${inputCls('spo2Pct', 'w-full px-2.5 py-1.5')}`}
                />
                <Err f="spo2Pct" />
              </div>

              {/* Random Blood Sugar */}
              <div className={card('bslR')}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="vit-bslR" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Blood Sugar (R)</label>
                  <span className="text-[10px] font-mono text-slate-400 bg-white dark:bg-slate-900 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">mg/dL</span>
                </div>
                <input
                  type="number"
                  step={1}
                  {...rangeProps('bslR')}
                  {...a11y('bslR')}
                  value={vitals.bslR || ''}
                  {...numberGuards(false)}
                  onChange={e => updateCurrentVisitVitals({ bslR: e.target.value ? Number(e.target.value) : '' })}
                  className={`${inputCls('bslR', 'w-full px-2.5 py-1.5')}`}
                />
                <Err f="bslR" />
              </div>
            </div>
          </div>

          {/* Before Case Taking */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
              <label htmlFor="vit-caseBeforeTaking" className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Before Case Taking <span aria-hidden="true" className="text-rose-600">*</span>
              </label>
            </div>
            <div>
              <textarea
                rows={3}
                maxLength={CASE_BEFORE_TAKING_MAX}
                {...a11y('caseBeforeTaking')}
                value={vitals.caseBeforeTaking || ''}
                onChange={e => updateCurrentVisitVitals({ caseBeforeTaking: e.target.value })}
                placeholder="Enter observation before case taking..."
                className={`w-full px-3 py-2 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border rounded-lg text-xs outline-hidden transition-colors resize-none ${errOf('caseBeforeTaking') ? 'border-rose-600 dark:border-rose-500 ring-1 ring-rose-600/50' : 'border-slate-200 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500'}`}
              />
              <Err f="caseBeforeTaking" />
            </div>
          </div>

          {showErrors && summaryNote && Object.keys(vitalErrors).length > 0 && (
            <p role="alert" className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-800 dark:text-rose-300">
              {vitalsSummary(vitalErrors)}
            </p>
          )}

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
          </>) : (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-8 text-center">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Pick a patient to record vitals</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Search a registered patient above, or press {isDoctor ? 'Vitals' : 'Select'} on someone in today's queue. New patient? Press <strong>New visit</strong> at the top.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* OPD Queue List */}
      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors">
        <div className="bg-slate-50 dark:bg-slate-800/80 px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-xs">Today's Patient Queue ({queue.length})</h3>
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
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400 dark:text-slate-400 text-xs">
                    No patients in today's queue yet. Search a registered patient above, or press "New visit" at the top to register someone new.
                  </td>
                </tr>
              ) : (
                queue.map(v => {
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
                      {pat ? formatFullName({ title: pat.title, firstName: pat.firstName, surname: pat.surname }) : 'Patient'}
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
                            // A visit is finished only from the case paper, where the fee must be filled in.
                            if (nextStatus === 'Completed' && v.status !== 'Completed') return;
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
                          <option value="Completed" disabled={v.status !== 'Completed'}>{v.status === 'Completed' ? 'Completed' : 'Completed (save case paper with fee)'}</option>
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
                        <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentVisitId(v.id);
                            setSelectedPatientId(v.patientId);
                          }}
                          aria-label={`Record vitals for ${pat ? formatFullName(pat) : 'this patient'}`}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-transparent dark:border-slate-700 rounded text-xs font-medium cursor-pointer transition-colors"
                        >
                          Vitals
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentVisitId(v.id);
                            setSelectedPatientId(v.patientId);
                            // updateCurrentVisit would still point at the previous visit here, so name this one.
                            // Without the intake note the case-paper gate writes it first, then marks the visit.
                            if (v.status !== 'Completed' && !caseBeforeTakingProblem(v.vitals.caseBeforeTaking)) {
                              updateVisit(v.id, { status: 'In Consultation' });
                            }
                            setActiveTab('casepaper');
                          }}
                          className="px-2.5 py-1 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded text-xs font-semibold cursor-pointer inline-flex items-center gap-1 transition-colors"
                        >
                          <span>Consult</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                        </span>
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
