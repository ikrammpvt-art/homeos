import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  COMMON_LOCATIONS, 
  COMMON_SENSATIONS, 
  COMMON_MODALITIES, 
  COMMON_CONCOMITANTS, 
  COMMON_HOMEOPATHIC_REMEDIES,
  COMMON_POTENCIES 
} from '../data/mockData';
import { PhysicalGeneralsModal } from './PhysicalGeneralsModal';
import { LanguagesOfMindModal } from './LanguagesOfMindModal';
import { PrescriptionPrintModal } from './PrescriptionPrintModal';
import { FunctionalMatrixView } from './FunctionalMatrixView';
import { AiVoiceCaseTakingModal } from './AiVoiceCaseTakingModal';
import { 
  Plus, 
  Trash2, 
  Save, 
  Printer, 
  Sparkles, 
  HeartPulse, 
  Brain, 
  Activity, 
  Calendar, 
  Check,
  RotateCcw,
  FileCheck,
  Mic,
  Layers
} from 'lucide-react';

export const CasePaper: React.FC = () => {
  const { 
    currentVisit, 
    selectedPatient, 
    updateCurrentVisit, 
    updateCurrentVisitCaseHistory, 
    updateCurrentVisitVitals,
    addSymptom, 
    deleteSymptom, 
    addPrescription, 
    deletePrescription, 
    setActiveTab,
    stats 
  } = useClinic();

  // Modal controls
  const [isPhysicalGeneralsOpen, setIsPhysicalGeneralsOpen] = useState(false);
  const [isMindLanguagesOpen, setIsMindLanguagesOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printMode, setPrintMode] = useState<'P' | 'DR'>('P');
  const [isMatrixModalOpen, setIsMatrixModalOpen] = useState(false);
  const [isAiVoiceModalOpen, setIsAiVoiceModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState(false);

  // Symptom Totality Builder inputs
  const [symLocation, setSymLocation] = useState(COMMON_LOCATIONS[0]);
  const [symSensation, setSymSensation] = useState(COMMON_SENSATIONS[0]);
  const [symModalities, setSymModalities] = useState(COMMON_MODALITIES[0]);
  const [symConcomitant, setSymConcomitant] = useState(COMMON_CONCOMITANTS[0]);

  // Prescription builder inputs
  const [rxMedicineName, setRxMedicineName] = useState(COMMON_HOMEOPATHIC_REMEDIES[0].name);
  const [rxPotency, setRxPotency] = useState('200C');
  const [rxPrescription, setRxPrescription] = useState('4 globules in morning on empty stomach');
  const [rxTips, setRxTips] = useState('Take dry on tongue, avoid strong smelling food 20m before/after');
  const [rxDays, setRxDays] = useState<number>(14);
  const [rxGenericName, setRxGenericName] = useState('');

  // Age Bar timeline input
  const [ageBarAge, setAgeBarAge] = useState('25');
  const [ageBarYear, setAgeBarYear] = useState('2026');
  const [ageBarHistory, setAgeBarHistory] = useState('');

  if (!currentVisit || !selectedPatient) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 m-6">
        <p className="text-slate-500">Please register or select a patient to open OPD Visit Case Paper.</p>
      </div>
    );
  }

  const caseHistory = currentVisit.caseHistory;
  const vitals = currentVisit.vitals;

  const updateHistory = (field: keyof typeof caseHistory, value: any) => {
    updateCurrentVisitCaseHistory({ [field]: value });
  };

  const handleAddSymptom = () => {
    if (!symSensation && !symLocation) return;
    addSymptom({
      location: symLocation,
      sensation: symSensation,
      modalities: symModalities,
      concomitant: symConcomitant,
    });
  };

  const handleAddPrescription = () => {
    if (!rxMedicineName) return;
    addPrescription({
      medicineName: rxMedicineName,
      potency: rxPotency,
      prescription: rxPrescription,
      tips: rxTips,
      days: Number(rxDays) || 7,
      yesGenericName: rxGenericName || (COMMON_HOMEOPATHIC_REMEDIES.find(r => r.name === rxMedicineName)?.indications.slice(0, 30) || ''),
    });
    // Reset defaults
    setRxMedicineName(COMMON_HOMEOPATHIC_REMEDIES[1]?.name || '');
  };

  const handleSave = () => {
    updateCurrentVisit({ status: 'Completed' });
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 2500);
  };

  const handleOpenPrint = (mode: 'P' | 'DR') => {
    setPrintMode(mode);
    setIsPrintModalOpen(true);
  };

  return (
    <div className="p-5 max-w-[1600px] mx-auto space-y-4">
      {saveToast && (
        <div className="bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-lg flex items-center justify-between animate-bounce">
          <div className="flex items-center gap-2">
            <Check className="w-5 h-5" />
            <span className="font-semibold text-sm">Case Paper Saved & Completed Successfully!</span>
          </div>
        </div>
      )}

      {/* Top Banner Replicating 3.jpeg */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Main Title Bar */}
        <div className="bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-800 text-white px-5 py-2 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-extrabold tracking-wider uppercase">
              O.P.D. VISIT CASE PAPER
            </h2>
            <button
              type="button"
              onClick={() => setIsAiVoiceModalOpen(true)}
              className="px-3 py-1 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-slate-950 font-black text-xs rounded-lg shadow-md cursor-pointer flex items-center gap-1.5 transition-all animate-pulse"
            >
              <Mic className="w-3.5 h-3.5 text-rose-700" />
              <span>🎙️ AI Hindi Voice Case Taking</span>
            </button>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono">
            <span>VISIT NO: <strong className="text-teal-200">{currentVisit.visitNo}</strong></span>
            <span>DATE: <strong>{currentVisit.date}</strong></span>
            <span>TIME: <strong>{currentVisit.time}</strong></span>
          </div>
        </div>

        {/* Patient Summary Header Row (matches 3.jpeg top line) */}
        <div className="bg-slate-100/90 px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            {/* Pen. P Badge */}
            <span className="px-2 py-0.5 bg-rose-200 text-rose-900 rounded font-bold">
              Pen. P: {stats.pendingPatients}
            </span>

            <span className="text-slate-500">Name:</span>
            <span className="font-extrabold text-slate-900">
              {selectedPatient.title} {selectedPatient.firstName} {selectedPatient.middleName} {selectedPatient.surname}
            </span>

            <span className="text-slate-500 ml-2">Age:</span>
            <span className="font-bold text-slate-800">{selectedPatient.age} {selectedPatient.ageUnit}</span>

            <span className="text-slate-500 ml-2">Sex:</span>
            <span className="font-bold text-slate-800">{selectedPatient.gender}</span>

            <span className="text-slate-500 ml-2">PRN NO:</span>
            <span className="font-mono font-extrabold text-teal-800 bg-white px-2 py-0.5 rounded border border-teal-200">
              {currentVisit.prn}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Vis. P Badge */}
            <span className="px-2 py-0.5 bg-emerald-200 text-emerald-900 rounded font-bold">
              Vis. P: {stats.visitedPatients}
            </span>
          </div>
        </div>

        {/* Vitals Ribbon (BP, Pulse, HT, WT, BMI, SpO2, RR, RBS from 3.jpeg) */}
        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2 text-xs items-center">
          <div>
            <label className="text-[10px] font-bold text-slate-500 block">B.P. (mm/Hg)</label>
            <input
              type="text"
              placeholder="120/80"
              value={vitals.bpSys ? `${vitals.bpSys}/${vitals.bpDia}` : ''}
              onChange={e => {
                const parts = e.target.value.split('/');
                updateCurrentVisitVitals({
                  bpSys: parts[0] ? Number(parts[0]) : '',
                  bpDia: parts[1] ? Number(parts[1]) : '',
                });
              }}
              className="w-full p-1 bg-white border border-slate-300 rounded font-bold text-xs"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 block">Pulse (BPM)</label>
            <input
              type="number"
              placeholder="74"
              value={vitals.pulseBpm}
              onChange={e => updateCurrentVisitVitals({ pulseBpm: e.target.value ? Number(e.target.value) : '' })}
              className="w-full p-1 bg-white border border-slate-300 rounded font-bold text-xs"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 block">HT (CMS)</label>
            <input
              type="number"
              placeholder="172"
              value={vitals.heightCm}
              onChange={e => updateCurrentVisitVitals({ heightCm: e.target.value ? Number(e.target.value) : '' })}
              className="w-full p-1 bg-white border border-slate-300 rounded font-bold text-xs"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 block">WT (KG)</label>
            <input
              type="number"
              placeholder="68"
              value={vitals.weightKg}
              onChange={e => updateCurrentVisitVitals({ weightKg: e.target.value ? Number(e.target.value) : '' })}
              className="w-full p-1 bg-white border border-slate-300 rounded font-bold text-xs"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-rose-600 block">BMI</label>
            <input
              type="text"
              readOnly
              value={vitals.bmi || ''}
              className="w-full p-1 bg-rose-50 border border-rose-200 rounded font-bold text-xs text-rose-900"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 block">SpO2 (%)</label>
            <input
              type="number"
              placeholder="99"
              value={vitals.spo2Pct}
              onChange={e => updateCurrentVisitVitals({ spo2Pct: e.target.value ? Number(e.target.value) : '' })}
              className="w-full p-1 bg-white border border-slate-300 rounded font-bold text-xs"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 block">RR</label>
            <input
              type="number"
              placeholder="18"
              value={vitals.rrBpm}
              onChange={e => updateCurrentVisitVitals({ rrBpm: e.target.value ? Number(e.target.value) : '' })}
              className="w-full p-1 bg-white border border-slate-300 rounded font-bold text-xs"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 block">RBS (mg/dL)</label>
            <input
              type="number"
              placeholder="104"
              value={vitals.bslR}
              onChange={e => updateCurrentVisitVitals({ bslR: e.target.value ? Number(e.target.value) : '' })}
              className="w-full p-1 bg-white border border-slate-300 rounded font-bold text-xs"
            />
          </div>
        </div>
      </div>

      {/* Row 1: Classical Homeopathic Symptom Totality Builder (Location, Sensation, Modalities, Concomitant + ADD) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Symptom Matrix Input Box (Left 4 cols) */}
        <div className="lg:col-span-4 bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <span className="text-xs font-black text-teal-900 uppercase tracking-wide">
              Kent / Boenninghausen Symptom Matrix
            </span>
            <span className="text-[10px] bg-teal-50 text-teal-800 px-2 py-0.5 rounded font-bold">Totality</span>
          </div>

          <div>
            <label className="text-[11px] font-bold text-blue-900 block mb-1">Location</label>
            <select
              value={symLocation}
              onChange={e => setSymLocation(e.target.value)}
              className="w-full p-1.5 bg-slate-50 text-xs rounded border border-slate-300 font-medium"
            >
              {COMMON_LOCATIONS.map(l => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-bold text-blue-900 block mb-1">Sensation</label>
            <input
              type="text"
              placeholder="Burning, throbbing, stitching..."
              value={symSensation}
              onChange={e => setSymSensation(e.target.value)}
              className="w-full p-1.5 bg-slate-50 text-xs rounded border border-slate-300"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-blue-900 block mb-1">Modalities (&lt; Agg / &gt; Amel)</label>
            <input
              type="text"
              placeholder="< Cold, < 4-8 PM; > Open air, > Warmth..."
              value={symModalities}
              onChange={e => setSymModalities(e.target.value)}
              className="w-full p-1.5 bg-slate-50 text-xs rounded border border-slate-300"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-blue-900 block mb-1">Concomitant</label>
            <input
              type="text"
              placeholder="Simultaneous symptoms, thirst, sweat, chill..."
              value={symConcomitant}
              onChange={e => setSymConcomitant(e.target.value)}
              className="w-full p-1.5 bg-slate-50 text-xs rounded border border-slate-300"
            />
          </div>

          {/* Green ADD Button matching 3.jpeg */}
          <button
            type="button"
            onClick={handleAddSymptom}
            className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white rounded-lg text-xs font-black tracking-wider shadow-md shadow-emerald-600/20 cursor-pointer flex items-center justify-center gap-1"
          >
            <Plus className="w-4 h-4" />
            <span>ADD TO CHIEF COMPLAINTS</span>
          </button>
        </div>

        {/* Center: Chief Complaints & Associated Complaint (matches 3.jpeg center boxes) */}
        <div className="lg:col-span-4 space-y-3">
          {/* Chief Complaints Box */}
          <div className="bg-white p-3 rounded-xl border border-amber-200 shadow-xs space-y-1.5">
            <div className="bg-amber-100/70 px-3 py-1 rounded text-xs font-extrabold text-amber-900 uppercase text-center">
              CHIEF COMPLAINTS
            </div>
            <textarea
              rows={4}
              placeholder="Structured symptoms and patient's chief complaints..."
              value={caseHistory.chiefComplaints}
              onChange={e => updateHistory('chiefComplaints', e.target.value)}
              className="w-full p-2 bg-slate-50 text-xs rounded-lg border border-slate-300 focus:bg-white"
            />
          </div>

          {/* Associated Complaint & Observation */}
          <div className="bg-white p-3 rounded-xl border border-sky-200 shadow-xs space-y-1.5">
            <div className="bg-sky-100/70 px-3 py-1 rounded text-xs font-extrabold text-sky-900 uppercase text-center">
              Associated complaint and observation
            </div>
            <textarea
              rows={3}
              placeholder="Associated pathological conditions, clinic observations..."
              value={caseHistory.associatedComplaints}
              onChange={e => updateHistory('associatedComplaints', e.target.value)}
              className="w-full p-2 bg-slate-50 text-xs rounded-lg border border-slate-300 focus:bg-white"
            />
          </div>
        </div>

        {/* Right: Age Bar / Timeline (matches 3.jpeg right side) */}
        <div className="lg:col-span-4 bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1">
            <span className="text-xs font-extrabold uppercase text-teal-900">AGE BAR & PAST HISTORY</span>
            <div className="flex items-center gap-3 text-[10px]">
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" defaultChecked className="rounded text-teal-600" />
                <span>Copy to Past History</span>
              </label>
              <button
                onClick={() => setIsMatrixModalOpen(true)}
                className="text-teal-700 font-bold hover:underline cursor-pointer"
              >
                Graph ↗
              </button>
            </div>
          </div>

          {/* Mini Table of Age Bar Entries */}
          <div className="overflow-x-auto max-h-36 overflow-y-auto">
            <table className="w-full text-[11px] text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                  <th className="p-1 font-bold">Age</th>
                  <th className="p-1 font-bold">Year</th>
                  <th className="p-1 font-bold">Clinical History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(currentVisit.functionalMatrix.timeline || []).map(tl => (
                  <tr key={tl.id}>
                    <td className="p-1 font-mono font-bold text-slate-800">{tl.age} Y</td>
                    <td className="p-1 font-mono text-slate-600">{tl.year}</td>
                    <td className="p-1 text-slate-700 truncate max-w-[140px]">{tl.history}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Add to Age Bar quick row */}
          <div className="grid grid-cols-12 gap-1.5 pt-1">
            <input
              type="text"
              placeholder="Age"
              value={ageBarAge}
              onChange={e => setAgeBarAge(e.target.value)}
              className="col-span-3 p-1 bg-slate-50 text-xs rounded border border-slate-300 font-mono"
            />
            <input
              type="text"
              placeholder="Year"
              value={ageBarYear}
              onChange={e => setAgeBarYear(e.target.value)}
              className="col-span-3 p-1 bg-slate-50 text-xs rounded border border-slate-300 font-mono"
            />
            <input
              type="text"
              placeholder="Event / Illness"
              value={ageBarHistory}
              onChange={e => setAgeBarHistory(e.target.value)}
              className="col-span-6 p-1 bg-slate-50 text-xs rounded border border-slate-300"
            />
          </div>
        </div>
      </div>

      {/* Row 2: 12 Detailed Homeopathic Case Taking Modules (matches grid in 3.jpeg) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between border-b border-slate-200 pb-2">
          <div className="flex items-center gap-3">
            <span className="text-xs font-black uppercase tracking-wider text-slate-800">
              Constitutional Case Taking Modules
            </span>

            {/* Radio R / D (Repertory vs Detail) from 3.jpeg */}
            <div className="flex items-center gap-2 bg-slate-100 px-2.5 py-0.5 rounded-lg text-xs font-bold">
              <span className="text-slate-500">Mode:</span>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="caseTakingMode"
                  checked={caseHistory.caseTakingMode === 'R'}
                  onChange={() => updateHistory('caseTakingMode', 'R')}
                  className="text-teal-600"
                />
                <span>R (Repertory)</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="caseTakingMode"
                  checked={caseHistory.caseTakingMode === 'D'}
                  onChange={() => updateHistory('caseTakingMode', 'D')}
                  className="text-teal-600"
                />
                <span>D (Detail)</span>
              </label>
            </div>
          </div>

          {/* Functional Modals Buttons (Physical Generals, Mind, FMCN Matrix, AI Hindi Voice) */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsAiVoiceModalOpen(true)}
              className="px-3.5 py-1.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-slate-950 rounded-lg text-xs font-black cursor-pointer flex items-center gap-1.5 shadow-sm shadow-amber-500/30"
            >
              <Mic className="w-3.5 h-3.5 text-slate-950" />
              <span>🎙️ AI Hindi Voice (30-45 Min)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPhysicalGeneralsOpen(true)}
              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-900 rounded-lg text-xs font-extrabold cursor-pointer flex items-center gap-1.5 shadow-2xs"
            >
              <HeartPulse className="w-3.5 h-3.5 text-rose-600" />
              <span>Physical Generals (4.jpeg)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMindLanguagesOpen(true)}
              className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 rounded-lg text-xs font-extrabold cursor-pointer flex items-center gap-1.5 shadow-2xs"
            >
              <Brain className="w-3.5 h-3.5 text-amber-700" />
              <span>Languages of Mind (5.jpeg)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMatrixModalOpen(true)}
              className="px-3 py-1.5 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 rounded-lg text-xs font-extrabold cursor-pointer flex items-center gap-1.5 shadow-2xs"
            >
              <Activity className="w-3.5 h-3.5 text-teal-700" />
              <span>FMCN Matrix (PDF)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('repertory')}
              className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 text-indigo-950 rounded-lg text-xs font-black cursor-pointer flex items-center gap-1.5 shadow-2xs"
            >
              <Layers className="w-3.5 h-3.5 text-indigo-700" />
              <span>Radar Repertory Grid ↗</span>
            </button>
          </div>
        </div>

        {/* 10 Detailed History Grid Boxes matching 3.jpeg */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          {/* Box 1: On Going Regular medicine continuing */}
          <div className="bg-amber-50/50 p-2.5 rounded-lg border border-amber-200 space-y-1">
            <span className="font-extrabold text-[11px] text-amber-950 block truncate">
              On Going Regular medicine continuing
            </span>
            <textarea
              rows={3}
              placeholder="Allopathic/ayurvedic meds..."
              value={caseHistory.ongoingMedicine}
              onChange={e => updateHistory('ongoingMedicine', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 2: Family History */}
          <div className="bg-orange-50/50 p-2.5 rounded-lg border border-orange-200 space-y-1">
            <span className="font-extrabold text-[11px] text-orange-950 block truncate">
              Family History
            </span>
            <textarea
              rows={3}
              placeholder="Miasms, diabetes, HTN in family..."
              value={caseHistory.familyHistory}
              onChange={e => updateHistory('familyHistory', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 3: Sexual h/o and surgical h/o */}
          <div className="bg-rose-50/50 p-2.5 rounded-lg border border-rose-200 space-y-1">
            <span className="font-extrabold text-[11px] text-rose-950 block truncate">
              Sexual h/o and surgical h/o
            </span>
            <textarea
              rows={3}
              placeholder="Past surgeries, reproductive health..."
              value={caseHistory.sexualAndSurgicalHistory}
              onChange={e => updateHistory('sexualAndSurgicalHistory', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 4: Disease h/o and pattern theme */}
          <div className="bg-amber-50/50 p-2.5 rounded-lg border border-amber-200 space-y-1">
            <span className="font-extrabold text-[11px] text-amber-950 block truncate">
              Disease h/o and pattern theme
            </span>
            <textarea
              rows={3}
              placeholder="Pattern of disease, relapses..."
              value={caseHistory.diseaseHistoryAndPattern}
              onChange={e => updateHistory('diseaseHistoryAndPattern', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 5: Turning & triggering point & stress factor */}
          <div className="bg-sky-50/50 p-2.5 rounded-lg border border-sky-200 space-y-1">
            <span className="font-extrabold text-[11px] text-sky-950 block truncate">
              Turning & triggering point & stress
            </span>
            <textarea
              rows={3}
              placeholder="Emotional stress, grief, mortification..."
              value={caseHistory.turningAndTriggeringPoints}
              onChange={e => updateHistory('turningAndTriggeringPoints', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 6: Investigation adv diet advised */}
          <div className="bg-amber-50/50 p-2.5 rounded-lg border border-amber-200 space-y-1">
            <span className="font-extrabold text-[11px] text-amber-950 block truncate">
              Investigation adv diet advised
            </span>
            <textarea
              rows={3}
              placeholder="Blood tests, scans, dietary dos/donts..."
              value={caseHistory.investigationDietAdvised}
              onChange={e => updateHistory('investigationDietAdvised', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 7: Medicine prescribe rationale */}
          <div className="bg-orange-50/50 p-2.5 rounded-lg border border-orange-200 space-y-1">
            <span className="font-extrabold text-[11px] text-orange-950 block truncate">
              Medicine prescribe
            </span>
            <textarea
              rows={3}
              placeholder="Constitutional remedy selection notes..."
              value={caseHistory.medicinePrescribedNotes}
              onChange={e => updateHistory('medicinePrescribedNotes', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 8: Rubric and Gesture */}
          <div className="bg-sky-50/50 p-2.5 rounded-lg border border-sky-200 space-y-1">
            <span className="font-extrabold text-[11px] text-sky-950 block truncate">
              Rubric and Gesture
            </span>
            <textarea
              rows={3}
              placeholder="Repertory rubrics, gestures, tone..."
              value={caseHistory.rubricAndGesture}
              onChange={e => updateHistory('rubricAndGesture', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 9: Remedies and Review Case */}
          <div className="bg-sky-50/50 p-2.5 rounded-lg border border-sky-200 space-y-1">
            <span className="font-extrabold text-[11px] text-sky-950 block truncate">
              Remedies and Review Case
            </span>
            <textarea
              rows={3}
              placeholder="Differential diagnosis, remedy comparisons..."
              value={caseHistory.remediesAndReviewCase}
              onChange={e => updateHistory('remediesAndReviewCase', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          {/* Box 10: Summary of the case */}
          <div className="bg-sky-50/50 p-2.5 rounded-lg border border-sky-200 space-y-1">
            <span className="font-extrabold text-[11px] text-sky-950 block truncate">
              Summary of the case
            </span>
            <textarea
              rows={3}
              placeholder="Case synthesis, miasm, prognosis..."
              value={caseHistory.summaryOfTheCase}
              onChange={e => updateHistory('summaryOfTheCase', e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>
        </div>

        {/* Fees / Special Instruction and SOS Dosage extra question */}
        <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
          <label className="text-[11px] font-bold text-slate-700 block mb-1">
            Fees / Special instruction and SOS dosage extra question:
          </label>
          <input
            type="text"
            placeholder="e.g. Fees: ₹600; In case of acute fever/vomiting take 4 pills of Arsenic 30 SOS every 2 hours..."
            value={caseHistory.feesSpecialInstructionSos}
            onChange={e => updateHistory('feesSpecialInstructionSos', e.target.value)}
            className="w-full p-2 bg-white text-xs rounded border border-slate-300 font-semibold"
          />
        </div>
      </div>

      {/* Row 3: Medicine Prescription Section (matches lower half of 3.jpeg) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-4">
        {/* Prescription Header Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-3">
            <span className="text-xs font-black uppercase text-teal-900">
              Medicine Prescription & Dispenser
            </span>

            {/* Follow Up Checkbox & Date */}
            <div className="flex items-center gap-2 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 text-xs">
              <label className="flex items-center gap-1 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!currentVisit.followUpDate}
                  onChange={e => {
                    if (e.target.checked) {
                      const next = new Date();
                      next.setDate(next.getDate() + 14);
                      updateCurrentVisit({ followUpDate: next.toISOString().split('T')[0] });
                    } else {
                      updateCurrentVisit({ followUpDate: '' });
                    }
                  }}
                  className="rounded text-teal-600"
                />
                <span>Follow UP:</span>
              </label>
              <input
                type="date"
                value={currentVisit.followUpDate || ''}
                onChange={e => updateCurrentVisit({ followUpDate: e.target.value })}
                className="p-1 bg-white text-xs rounded border border-slate-300 font-mono"
              />
            </div>
          </div>

          {/* Multilingual Selector: Marathi, English, Hindi (matches 3.jpeg radio buttons) */}
          <div className="flex items-center gap-4 bg-slate-100 px-3 py-1 rounded-xl text-xs font-bold">
            <span className="text-slate-500">Language:</span>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="prescriptionLang"
                checked={currentVisit.prescriptionLanguage === 'Marathi'}
                onChange={() => updateCurrentVisit({ prescriptionLanguage: 'Marathi' })}
                className="text-teal-600"
              />
              <span>मराठी (Marathi)</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="prescriptionLang"
                checked={currentVisit.prescriptionLanguage === 'English'}
                onChange={() => updateCurrentVisit({ prescriptionLanguage: 'English' })}
                className="text-teal-600"
              />
              <span>English</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="prescriptionLang"
                checked={currentVisit.prescriptionLanguage === 'Hindi'}
                onChange={() => updateCurrentVisit({ prescriptionLanguage: 'Hindi' })}
                className="text-teal-600"
              />
              <span>हिंदी (Hindi)</span>
            </label>
          </div>
        </div>

        {/* Quick Add Medicine Bar */}
        <div className="bg-teal-50/60 p-3 rounded-xl border border-teal-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-3">
            <label className="block text-[10px] font-bold text-teal-900 mb-1">Medicine Name</label>
            <input
              type="text"
              list="remedies-list"
              value={rxMedicineName}
              onChange={e => setRxMedicineName(e.target.value)}
              placeholder="e.g. Lycopodium Clavatum"
              className="w-full p-2 bg-white text-xs rounded border border-slate-300 font-bold"
            />
            <datalist id="remedies-list">
              {COMMON_HOMEOPATHIC_REMEDIES.map(r => (
                <option key={r.name} value={r.name}>{r.indications}</option>
              ))}
            </datalist>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-teal-900 mb-1">Potency</label>
            <select
              value={rxPotency}
              onChange={e => setRxPotency(e.target.value)}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300 font-bold font-mono"
            >
              {COMMON_POTENCIES.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[10px] font-bold text-teal-900 mb-1">Prescription / Directions</label>
            <input
              type="text"
              value={rxPrescription}
              onChange={e => setRxPrescription(e.target.value)}
              placeholder="4 globules morning & night"
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[10px] font-bold text-teal-900 mb-1">Tips / Regimen</label>
            <input
              type="text"
              value={rxTips}
              onChange={e => setRxTips(e.target.value)}
              placeholder="Take dry on tongue"
              className="w-full p-2 bg-white text-xs rounded border border-slate-300"
            />
          </div>

          <div className="sm:col-span-1">
            <label className="block text-[10px] font-bold text-teal-900 mb-1">Days</label>
            <input
              type="number"
              value={rxDays}
              onChange={e => setRxDays(Number(e.target.value))}
              className="w-full p-2 bg-white text-xs rounded border border-slate-300 font-mono font-bold"
            />
          </div>

          <div className="sm:col-span-1">
            <button
              type="button"
              onClick={handleAddPrescription}
              className="w-full py-2 bg-teal-700 hover:bg-teal-800 text-white rounded font-bold text-xs shadow-xs cursor-pointer"
            >
              + Add
            </button>
          </div>
        </div>

        {/* Prescription Table matching 3.jpeg */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                <th className="p-2 font-bold">Medicine Name & Potency</th>
                <th className="p-2 font-bold">Prescription</th>
                <th className="p-2 font-bold">Tips</th>
                <th className="p-2 font-bold">Days</th>
                <th className="p-2 font-bold">Generic / Botanical Name</th>
                <th className="p-2 font-bold text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentVisit.prescriptions.map(rx => (
                <tr key={rx.id} className="hover:bg-slate-50">
                  <td className="p-2.5 font-bold text-slate-900">
                    <span className="text-teal-900">{rx.medicineName}</span>{' '}
                    <span className="font-mono text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200 text-[11px]">
                      {rx.potency}
                    </span>
                  </td>
                  <td className="p-2.5 font-medium text-slate-800">{rx.prescription}</td>
                  <td className="p-2.5 text-slate-600 text-[11px]">{rx.tips}</td>
                  <td className="p-2.5 font-mono font-bold text-slate-800">{rx.days}</td>
                  <td className="p-2.5 text-slate-500 italic">{rx.yesGenericName || 'Homeopathic'}</td>
                  <td className="p-2.5 text-right">
                    <button
                      onClick={() => deletePrescription(rx.id)}
                      className="text-rose-500 hover:text-rose-700 p-1 hover:bg-rose-50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer Controls & Stats Strip (matches footer of 3.jpeg) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
        {/* Patient Counters from 3.jpeg */}
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <div className="bg-slate-100 px-2.5 py-1 rounded border border-slate-200">
            Total Patients: <strong className="font-bold">{stats.totalPatients}</strong>
          </div>
          <div className="bg-slate-100 px-2.5 py-1 rounded border border-slate-200">
            Visited: <strong className="font-bold">{stats.visitedPatients}</strong>
          </div>
          <div className="bg-rose-100 text-rose-900 px-2.5 py-1 rounded border border-rose-300 font-bold">
            Pending: {stats.pendingPatients}
          </div>
          <div className="bg-slate-100 px-2.5 py-1 rounded border border-slate-200">
            New: <strong className="font-bold">{stats.newPatients}</strong>
          </div>
          <div className="bg-slate-100 px-2.5 py-1 rounded border border-slate-200">
            F/Up: <strong className="font-bold">{stats.followUpPatients}</strong>
          </div>
        </div>

        {/* Action Buttons (SAVE, PRINT, P/DR Radios, CANCEL from 3.jpeg) */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* Radio P / DR (Patient vs Doctor copy) */}
          <div className="flex items-center gap-3 bg-slate-100 px-3 py-1.5 rounded-lg text-xs font-bold">
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="printModeRadio"
                checked={printMode === 'P'}
                onChange={() => setPrintMode('P')}
                className="text-teal-600"
              />
              <span>P (Patient)</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="printModeRadio"
                checked={printMode === 'DR'}
                onChange={() => setPrintMode('DR')}
                className="text-teal-600"
              />
              <span>DR (Doctor)</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-extrabold shadow-md shadow-emerald-600/20 cursor-pointer flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            <span>SAVE CASE</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenPrint(printMode)}
            className="px-5 py-2 bg-teal-700 hover:bg-teal-800 active:scale-95 text-white rounded-xl text-xs font-extrabold shadow-md shadow-teal-700/20 cursor-pointer flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>PRINT ({printMode})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (confirm('Clear current unsaved changes in case paper?')) {
                // reload current visit
              }
            }}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
          >
            CANCEL
          </button>
        </div>
      </div>

      {/* Modals */}
      <PhysicalGeneralsModal
        isOpen={isPhysicalGeneralsOpen}
        onClose={() => setIsPhysicalGeneralsOpen(false)}
      />

      <LanguagesOfMindModal
        isOpen={isMindLanguagesOpen}
        onClose={() => setIsMindLanguagesOpen(false)}
      />

      <PrescriptionPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        mode={printMode}
      />

      <AiVoiceCaseTakingModal
        isOpen={isAiVoiceModalOpen}
        onClose={() => setIsAiVoiceModalOpen(false)}
      />

      {/* Functional Medicine Matrix Full Modal */}
      {isMatrixModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 bg-teal-800 text-white flex items-center justify-between">
              <span className="font-bold text-sm">FMCN Functional Medicine Matrix & Lifeline</span>
              <button
                onClick={() => setIsMatrixModalOpen(false)}
                className="p-1 text-teal-200 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto flex-1">
              <FunctionalMatrixView />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
