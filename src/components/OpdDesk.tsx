import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { Vitals } from '../types';
import { 
  Heart, 
  Activity, 
  CheckSquare, 
  Search, 
  ArrowRight, 
  Clock, 
  FileText, 
  Check, 
  UserCheck, 
  AlertTriangle,
  Send,
  Lock,
  Key,
  ShieldCheck,
  CheckCircle2,
  Stethoscope
} from 'lucide-react';

export const OpdDesk: React.FC = () => {
  const { 
    visits, 
    patients, 
    currentVisit, 
    currentVisitId,
    updateCurrentVisitVitals, 
    updateCurrentVisit,
    createOpdVisit, 
    setCurrentVisitId, 
    setSelectedPatientId,
    setActiveTab, 
    stats 
  } = useClinic();
  const { isDoctor, isReceptionist, setIsLoginModalOpen, user } = useAuth();

  const [patientSearch, setPatientSearch] = useState('');
  const [saveToast, setSaveToast] = useState(false);
  const [dispatchToast, setDispatchToast] = useState<string | null>(null);

  // Active visit or fallback to first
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
    consent: true,
    opdCasePaper: true,
    video: false,
    refBy: '',
    refTo: '',
  };

  // Height & Weight BMI auto calculation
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

  const handleSaveOpd = (proceedToCase = false) => {
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 2500);

    if (proceedToCase) {
      if (isDoctor) {
        if (activeVisit) {
          updateCurrentVisit({ status: 'In Consultation' });
        }
        setActiveTab('casepaper');
      } else {
        // Receptionist: Mark as queued and show confirmation
        if (activeVisit) {
          updateCurrentVisit({ status: 'Waiting' });
        }
        const patName = activePatient 
          ? `${activePatient.title} ${activePatient.firstName} ${activePatient.surname}` 
          : 'Patient';
        setDispatchToast(`Token #${activeVisit?.opdNo || '1'} for ${patName} is dispatched to Doctor's waiting queue!`);
        setTimeout(() => setDispatchToast(null), 5000);
      }
    }
  };

  const getBmiCategory = (bmiVal: number | '') => {
    if (!bmiVal) return { label: 'Normal', color: 'bg-slate-100 text-slate-700' };
    if (bmiVal < 18.5) return { label: 'Underweight', color: 'bg-amber-100 text-amber-800' };
    if (bmiVal <= 24.9) return { label: 'Normal (Ideal)', color: 'bg-emerald-100 text-emerald-800' };
    if (bmiVal <= 29.9) return { label: 'Overweight', color: 'bg-orange-100 text-orange-800' };
    return { label: 'Obese', color: 'bg-rose-100 text-rose-800' };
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
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {dispatchToast && (
        <div className="bg-gradient-to-r from-teal-800 to-emerald-700 text-white px-5 py-3.5 rounded-2xl shadow-xl flex items-center justify-between animate-in slide-in-from-top-4 duration-200 border border-teal-600/30">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 text-teal-200" />
            </div>
            <div>
              <div className="font-bold text-sm text-white">Patient Successfully Forwarded to Doctor</div>
              <div className="text-xs text-teal-100">{dispatchToast}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDispatchToast(null)}
            className="text-xs bg-white/20 hover:bg-white/30 text-white px-3 py-1 rounded-lg font-bold transition-colors cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {saveToast && (
        <div className="bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-lg flex items-center justify-between animate-bounce">
          <div className="flex items-center gap-2">
            <Check className="w-5 h-5" />
            <span className="font-semibold text-sm">OPD Visit & Vitals Saved Successfully!</span>
          </div>
        </div>
      )}

      {/* Receptionist Status & Security Ribbon */}
      {isReceptionist && (
        <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-800 shrink-0">
              <ShieldCheck className="w-5 h-5 text-amber-700" />
            </div>
            <div>
              <div className="font-bold text-xs text-amber-950 flex items-center gap-2">
                <span>Front-Desk Mode Active: OPD Intake & Vitals Desk</span>
                <span className="text-[10px] px-2 py-0.2 rounded-full bg-amber-200/70 text-amber-900 font-extrabold uppercase">
                  Reception
                </span>
              </div>
              <p className="text-[11px] text-amber-800/90 mt-0.5">
                Record height, weight, BP, and blood sugar, then click <strong>"Send to Doctor Queue"</strong>. The Master Repertory Database and clinical totality records remain protected.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(true)}
            className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-xl text-xs font-bold text-amber-900 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Key className="w-3.5 h-3.5 text-amber-700" />
            <span>Doctor Sign-In / Takeover</span>
          </button>
        </div>
      )}

      {/* Main OPD Desk Card Replicating 2.jpeg */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
        {/* Screen Title Bar */}
        <div className="bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-800 text-white px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Activity className="w-5 h-5 text-teal-300" />
            <h2 className="text-lg font-bold tracking-wide">PATIENT REGISTRATION & OPD TRIAGE</h2>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="bg-white/10 px-3 py-1 rounded-md font-mono">
              Date: <span className="font-bold">{activeVisit?.date || '10-09-26'}</span>
            </div>
            <div className="bg-white/10 px-3 py-1 rounded-md font-mono">
              Time: <span className="font-bold">{activeVisit?.time || '07:55 PM'}</span>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Top Search & OPD Token Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-slate-50 p-4 rounded-xl border border-slate-200">
            {/* Search Patients */}
            <div className="lg:col-span-6 relative">
              <label className="block text-xs font-bold text-rose-700 mb-1">Search Patients</label>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Enter PRN, Patient Name or Mobile..."
                  value={patientSearch}
                  onChange={e => setPatientSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500 font-medium"
                />
              </div>

              {/* Dropdown if searched */}
              {patientSearch.trim() && filteredPatients.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-30 max-h-56 overflow-y-auto">
                  {filteredPatients.map(p => (
                    <button
                      key={p.id}
                      onClick={() => {
                        createOpdVisit(p.id);
                        setPatientSearch('');
                      }}
                      className="w-full p-2.5 text-left text-xs hover:bg-teal-50 border-b border-slate-100 flex justify-between"
                    >
                      <span className="font-bold text-slate-800">
                        {p.title} {p.firstName} {p.surname}
                      </span>
                      <span className="font-mono text-teal-700 font-semibold">{p.prn}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* OPD No & Timestamp Box (matches blue boxes in 2.jpeg) */}
            <div className="lg:col-span-6 flex flex-wrap items-center gap-3">
              <div className="flex-1">
                <label className="block text-xs font-bold text-slate-700 mb-1">OPD No.</label>
                <div className="p-2 bg-teal-50 border border-teal-300 text-teal-950 font-mono font-extrabold text-sm rounded-lg shadow-inner">
                  {activeVisit?.opdNo || 'OPDNo9/7361/1'}
                </div>
              </div>
              <div className="flex-1">
                <label className="block text-xs font-bold text-slate-700 mb-1">OPD Session</label>
                <div className="p-2 bg-slate-100 border border-slate-300 text-slate-800 font-mono text-xs rounded-lg">
                  {activeVisit?.date || '10/09/2026'} {activeVisit?.time || '07:55 PM'}
                </div>
              </div>
            </div>
          </div>

          {/* Patient Details Snapshot Card */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">PRN No.</label>
              <div className="p-2 bg-white rounded-lg border border-slate-300 font-mono font-bold text-xs text-teal-800">
                {activePatient?.prn || 'PEACE2609/00019'}
              </div>
            </div>

            <div className="md:col-span-5">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Name</label>
              <div className="p-2 bg-white rounded-lg border border-slate-300 font-bold text-xs text-slate-900 truncate">
                {activePatient ? `${activePatient.title} ${activePatient.firstName} ${activePatient.middleName} ${activePatient.surname}` : 'Rajesh Ramesh Sharma'}
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Age</label>
              <div className="p-2 bg-white rounded-lg border border-slate-300 text-xs font-semibold text-slate-800">
                {activePatient?.age ? `${activePatient.age} ${activePatient.ageUnit}` : '25 Years'}
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Gender</label>
              <div className="p-2 bg-white rounded-lg border border-slate-300 text-xs font-semibold text-slate-800">
                {activePatient?.gender || 'Male'}
              </div>
            </div>

            <div className="md:col-span-12">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Guardian</label>
              <div className="p-2 bg-white rounded-lg border border-slate-300 text-xs text-slate-700">
                {activePatient?.guardianName ? `${activePatient.guardianPrefix}: ${activePatient.guardianName}` : 'Father: Ramesh Sharma'}
              </div>
            </div>
          </div>

          {/* Vitals Grid - Exactly matching 2.jpeg layout and measurements */}
          <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-500" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Clinical Vitals & Measurements
                </span>
              </div>
              <span className="text-xs text-slate-400">Auto-calculates BMI & health alerts</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Height */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Height <span className="text-slate-400 font-normal">(CMS)</span>
                </label>
                <input
                  type="number"
                  placeholder="e.g. 172"
                  value={vitals.heightCm}
                  onChange={e => handleHeightChange(e.target.value)}
                  className="w-full p-2.5 bg-white text-xs rounded-lg border border-slate-300 font-semibold focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {/* Weight */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Weight <span className="text-slate-400 font-normal">(KG)</span>
                </label>
                <input
                  type="number"
                  placeholder="e.g. 68"
                  value={vitals.weightKg}
                  onChange={e => handleWeightChange(e.target.value)}
                  className="w-full p-2.5 bg-white text-xs rounded-lg border border-slate-300 font-semibold focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {/* BMI (Highlighted red label in 2.jpeg) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-extrabold text-rose-600">BMI</label>
                  {vitals.bmi && (
                    <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${getBmiCategory(vitals.bmi).color}`}>
                      {getBmiCategory(vitals.bmi).label}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  readOnly
                  placeholder="Auto calculated"
                  value={vitals.bmi ? `${vitals.bmi} kg/m²` : ''}
                  className="w-full p-2.5 bg-rose-50 text-xs rounded-lg border border-rose-200 font-bold text-rose-900"
                />
              </div>

              {/* Pulse */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Pulse <span className="text-slate-400 font-normal">(BPM)</span>
                </label>
                <input
                  type="number"
                  placeholder="e.g. 74"
                  value={vitals.pulseBpm}
                  onChange={e => updateCurrentVisitVitals({ pulseBpm: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full p-2.5 bg-white text-xs rounded-lg border border-slate-300 font-semibold focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {/* Blood Pressure (Sys / Dia) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  B.P. <span className="text-slate-400 font-normal">(mm/Hg)</span>
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    placeholder="Sys (120)"
                    value={vitals.bpSys}
                    onChange={e => updateCurrentVisitVitals({ bpSys: e.target.value ? Number(e.target.value) : '' })}
                    className="w-full p-2.5 bg-white text-xs rounded-lg border border-slate-300 font-semibold"
                  />
                  <span className="text-slate-400 font-bold">/</span>
                  <input
                    type="number"
                    placeholder="Dia (80)"
                    value={vitals.bpDia}
                    onChange={e => updateCurrentVisitVitals({ bpDia: e.target.value ? Number(e.target.value) : '' })}
                    className="w-full p-2.5 bg-white text-xs rounded-lg border border-slate-300 font-semibold"
                  />
                </div>
              </div>

              {/* RR (Respiratory Rate) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  RR <span className="text-slate-400 font-normal">(Breaths/Min)</span>
                </label>
                <input
                  type="number"
                  placeholder="e.g. 18"
                  value={vitals.rrBpm}
                  onChange={e => updateCurrentVisitVitals({ rrBpm: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full p-2.5 bg-white text-xs rounded-lg border border-slate-300 font-semibold"
                />
              </div>

              {/* SPO2 */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  SPO2 <span className="text-slate-400 font-normal">(%)</span>
                </label>
                <input
                  type="number"
                  placeholder="e.g. 99"
                  value={vitals.spo2Pct}
                  onChange={e => updateCurrentVisitVitals({ spo2Pct: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full p-2.5 bg-white text-xs rounded-lg border border-slate-300 font-semibold"
                />
              </div>

              {/* BSL R (Pink box in 2.jpeg) */}
              <div>
                <label className="block text-xs font-bold text-rose-700 mb-1">
                  BSL R <span className="text-slate-400 font-normal">(mg/dL)</span>
                </label>
                <input
                  type="number"
                  placeholder="e.g. 104"
                  value={vitals.bslR}
                  onChange={e => updateCurrentVisitVitals({ bslR: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full p-2.5 bg-rose-100/70 border border-rose-300 text-xs rounded-lg font-bold text-rose-950 focus:bg-white"
                />
              </div>
            </div>

            {/* Case Before Case Taking (matching large box in 2.jpeg) */}
            <div>
              <label className="block text-xs font-bold text-teal-800 mb-1">
                Case before case taking (Triage / Presenting complaints notes)
              </label>
              <textarea
                rows={3}
                placeholder="Initial clinical triage notes, patient's immediate statement before deep case taking begins..."
                value={vitals.caseBeforeTaking || ''}
                onChange={e => updateCurrentVisitVitals({ caseBeforeTaking: e.target.value })}
                className="w-full p-3 bg-white text-xs rounded-lg border border-slate-300 focus:ring-2 focus:ring-teal-500 leading-relaxed"
              />
            </div>

            {/* Referral Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Ref. By</label>
                <input
                  type="text"
                  value={vitals.refBy || 'SELF'}
                  onChange={e => updateCurrentVisitVitals({ refBy: e.target.value })}
                  className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Ref. To</label>
                <input
                  type="text"
                  value={vitals.refTo || user?.name || 'Attending Doctor'}
                  onChange={e => updateCurrentVisitVitals({ refTo: e.target.value })}
                  className="w-full p-2 bg-white text-xs rounded-lg border border-slate-300 font-medium"
                />
              </div>
            </div>

            {/* Checkboxes: Consent, OPD Case Paper, Video (matches checkboxes in 2.jpeg) */}
            <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-slate-200">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vitals.consent}
                  onChange={e => updateCurrentVisitVitals({ consent: e.target.checked })}
                  className="w-4 h-4 rounded text-teal-600"
                />
                <span>Consent Given</span>
              </label>

              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vitals.opdCasePaper}
                  onChange={e => updateCurrentVisitVitals({ opdCasePaper: e.target.checked })}
                  className="w-4 h-4 rounded text-teal-600"
                />
                <span>OPD Case Paper Attached</span>
              </label>

              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vitals.video}
                  onChange={e => updateCurrentVisitVitals({ video: e.target.checked })}
                  className="w-4 h-4 rounded text-teal-600"
                />
                <span>Video Consultation</span>
              </label>
            </div>
          </div>

          {/* Action Buttons: Save in O.P.D. & Cancel / Send to Doctor Queue */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              {isReceptionist ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-amber-600" />
                  <span>Front Desk: Intake details will be handed off to {user?.name || 'attending doctor'}.</span>
                </>
              ) : (
                <>
                  <Stethoscope className="w-4 h-4 text-teal-700" />
                  <span>Doctor Desk: Direct case consultation & repertorization mode.</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('patients')}
                className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold transition-all cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => handleSaveOpd(false)}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
              >
                Save in O.P.D.
              </button>

              {isReceptionist ? (
                <button
                  type="button"
                  onClick={() => handleSaveOpd(true)}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-700 hover:from-teal-800 hover:to-emerald-800 active:scale-95 text-white text-xs font-extrabold shadow-lg shadow-teal-700/25 transition-all cursor-pointer flex items-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  <span>Send to Doctor Queue (Proceed)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSaveOpd(true)}
                  className="px-7 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-95 text-white text-xs font-extrabold shadow-lg shadow-teal-700/30 transition-all cursor-pointer flex items-center gap-2"
                >
                  <span>Proceed to Consultation Case Paper</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Today's OPD Waiting Queue */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-teal-600" />
            <h3 className="font-bold text-slate-900 text-sm">Today's OPD Queue ({visits.length} Visits)</h3>
          </div>
          <span className="text-xs text-slate-500">Live Doctor Consultation Desk Tracker</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                <th className="p-2.5 font-bold">OPD No</th>
                <th className="p-2.5 font-bold">PRN</th>
                <th className="p-2.5 font-bold">Patient Name</th>
                <th className="p-2.5 font-bold">Time</th>
                <th className="p-2.5 font-bold">Vitals Summary</th>
                <th className="p-2.5 font-bold">Status</th>
                <th className="p-2.5 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visits.map(v => {
                const pat = patients.find(p => p.id === v.patientId);
                return (
                  <tr
                    key={v.id}
                    className={`hover:bg-teal-50/40 transition-colors ${
                      v.id === activeVisit?.id ? 'bg-teal-50/70 font-medium' : ''
                    }`}
                  >
                    <td className="p-2.5 font-mono font-bold text-teal-800">{v.opdNo}</td>
                    <td className="p-2.5 font-mono text-slate-600">{v.prn}</td>
                    <td className="p-2.5 font-semibold text-slate-900">
                      {pat ? `${pat.title} ${pat.firstName} ${pat.surname}` : 'Patient'}
                    </td>
                    <td className="p-2.5 text-slate-500">{v.time}</td>
                    <td className="p-2.5 text-slate-600">
                      {v.vitals.bpSys ? `BP ${v.vitals.bpSys}/${v.vitals.bpDia}` : 'BP --'} •{' '}
                      {v.vitals.pulseBpm ? `${v.vitals.pulseBpm} bpm` : 'P --'} •{' '}
                      {v.vitals.bmi ? `BMI ${v.vitals.bmi}` : ''}
                    </td>
                    <td className="p-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          v.status === 'In Consultation'
                            ? 'bg-amber-100 text-amber-800 animate-pulse'
                            : v.status === 'Completed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : v.status === 'Waiting'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {v.status}
                      </span>
                    </td>
                    <td className="p-2.5 text-right">
                      {isDoctor ? (
                        <button
                          onClick={() => {
                            setCurrentVisitId(v.id);
                            setSelectedPatientId(v.patientId);
                            updateCurrentVisit({ status: 'In Consultation' });
                            setActiveTab('casepaper');
                          }}
                          className="px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold shadow-xs cursor-pointer inline-flex items-center gap-1"
                        >
                          <span>Open Case</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          {v.status === 'Waiting' || v.status === 'In Consultation' ? (
                            <span className="px-2.5 py-1 bg-sky-50 text-sky-800 border border-sky-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1">
                              <Check className="w-3 h-3 text-sky-600" />
                              <span>Queued for Dr</span>
                            </span>
                          ) : (
                            <button
                              onClick={() => {
                                setCurrentVisitId(v.id);
                                setSelectedPatientId(v.patientId);
                                updateCurrentVisit({ status: 'Waiting' });
                                const patName = pat ? `${pat.title} ${pat.firstName} ${pat.surname}` : 'Patient';
                                setDispatchToast(`Token #${v.opdNo} for ${patName} dispatched to Doctor Queue!`);
                                setTimeout(() => setDispatchToast(null), 4000);
                              }}
                              className="px-3 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer inline-flex items-center gap-1"
                            >
                              <Send className="w-3 h-3" />
                              <span>Send to Dr</span>
                            </button>
                          )}
                          <button
                            onClick={() => setIsLoginModalOpen(true)}
                            title="Doctor Takeover (Login with Google / Key)"
                            className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <Key className="w-3.5 h-3.5 text-amber-600" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
