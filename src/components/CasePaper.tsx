import { clinicDate } from '../services/clinicDate';
import React, { useState, useEffect } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  COMMON_HOMEOPATHIC_REMEDIES, 
  COMMON_POTENCIES 
} from '../data/mockData';
import { PhysicalGeneralsModal } from './PhysicalGeneralsModal';
import { LanguagesOfMindModal } from './LanguagesOfMindModal';
import { PrescriptionPrintModal } from './PrescriptionPrintModal';
import { AiVoiceCaseTakingModal } from './AiVoiceCaseTakingModal';
import { PatientTimelineTrajectory } from './PatientTimelineTrajectory';
import { PatientPastHistoryModal } from './PatientPastHistoryModal';
import { PatientAvatar } from './PatientAvatar';
import { 
  Trash2, 
  Save, 
  Printer, 
  HeartPulse, 
  Brain, 
  Check,
  Mic,
  Layers,
  Stethoscope,
  History,
  Pill,
  Copy,
  ArrowRight,
  Sparkles,
  Eye,
  MessageSquare,
  Zap
} from 'lucide-react';
import { analyzeCaseForTimeline } from '../services/caseTimelineSynthesizer';
import { pushEventToGoogleSheet } from '../services/googleSheetsSyncService';
import { useAuth } from '../context/AuthContext';
import { scheduleConsultationSummary } from '../services/whatsappService';

export const CasePaper: React.FC = () => {
  const { 
    currentVisit, 
    selectedPatient, 
    visits,
    updateCurrentVisit, 
    updateCurrentVisitCaseHistory, 
    updateCurrentVisitVitals,
    updateCurrentVisitMatrix,
    addPrescription, 
    deletePrescription, 
    setActiveTab,
    openWhatsAppForPatient,
  } = useClinic();
  const { user } = useAuth();

  const [isPhysicalGeneralsOpen, setIsPhysicalGeneralsOpen] = useState(false);
  const [isMindLanguagesOpen, setIsMindLanguagesOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printMode, setPrintMode] = useState<'P' | 'DR'>('P');
  const [timelineSyncNotice, setTimelineSyncNotice] = useState<string | null>(null);
  const [isAiVoiceModalOpen, setIsAiVoiceModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [saveToast, setSaveToast] = useState(false);
  const [isExpressMode, setIsExpressMode] = useState<boolean>(false);

  // Consultation Fee state (defaults to existing visit fee or 600)
  const [consultationFee, setConsultationFee] = useState<number>(() => currentVisit?.feesCharged || 600);

  // Prescription builder inputs
  const [rxMedicineName, setRxMedicineName] = useState(COMMON_HOMEOPATHIC_REMEDIES[0]?.name || '');
  const [rxPotency, setRxPotency] = useState('200C');
  const [rxPrescription, setRxPrescription] = useState('4 globules in morning on empty stomach');
  const [rxTips, setRxTips] = useState('Take dry on tongue, avoid strong smelling food 20m before/after');
  const [rxDays, setRxDays] = useState<number>(14);
  const [rxGenericName, setRxGenericName] = useState('');

  if (!currentVisit || !selectedPatient) {
    return (
      <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 m-6 transition-colors">
        <p className="text-slate-500 dark:text-slate-400 text-xs">Please select a patient from OPD queue or register to open the Consultation Desk.</p>
      </div>
    );
  }

  // Previous visits for this patient (excluding current open visit)
  const previousVisits = visits
    .filter(v => v.patientId === selectedPatient.id && v.id !== currentVisit.id)
    .sort((a, b) => {
      if (b.visitNo && a.visitNo && b.visitNo !== a.visitNo) {
        return b.visitNo - a.visitNo;
      }
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });

  const lastVisit = previousVisits[0];
  const lastRx = lastVisit?.prescriptions?.[0];

  const caseHistory = currentVisit.caseHistory;
  const vitals = currentVisit.vitals;

  const updateHistory = (field: keyof typeof caseHistory, value: any) => {
    updateCurrentVisitCaseHistory({ [field]: value });
  };

  const handleAnalyzeAndSyncTimeline = () => {
    if (!selectedPatient || !currentVisit) return;
    const patientAge = Number(selectedPatient.age) || 28;
    const result = analyzeCaseForTimeline({
      patientAge,
      chiefComplaints: caseHistory.chiefComplaints,
      associatedComplaints: caseHistory.associatedComplaints,
      diseaseHistoryAndPattern: caseHistory.diseaseHistoryAndPattern,
      turningAndTriggeringPoints: caseHistory.turningAndTriggeringPoints,
      sexualAndSurgicalHistory: caseHistory.sexualAndSurgicalHistory,
      familyHistory: caseHistory.familyHistory,
      ongoingMedicine: caseHistory.ongoingMedicine,
      mindLanguages: currentVisit.mindLanguages,
      existingTimeline: currentVisit.functionalMatrix?.timeline || [],
    });

    const newMilestones = result.detectedMilestones.filter(m => !m.isAlreadyOnTimeline);
    if (newMilestones.length === 0) {
      setTimelineSyncNotice('Case analyzed: Life Phase Timeline is already up to date with your case notes.');
      setTimeout(() => setTimelineSyncNotice(null), 3500);
      return;
    }

    const currentTimeline = currentVisit.functionalMatrix?.timeline || [];
    const updated = [
      ...currentTimeline,
      ...newMilestones.map(m => ({
        id: m.id,
        age: m.age,
        year: m.year,
        stage: m.stage,
        history: m.history,
      }))
    ];

    // Sort chronologically ascending
    updated.sort((a, b) => {
      const ageA = parseFloat(a.age) || 0;
      const ageB = parseFloat(b.age) || 0;
      if (ageA !== ageB) return ageA - ageB;
      const yrA = parseInt(a.year, 10) || 0;
      const yrB = parseInt(b.year, 10) || 0;
      return yrA - yrB;
    });

    updateCurrentVisitMatrix({ timeline: updated });
    setTimelineSyncNotice(`✨ Analyzed notes: Added ${newMilestones.length} milestone${newMilestones.length > 1 ? 's' : ''} to Life Phase Timeline!`);
    setTimeout(() => setTimelineSyncNotice(null), 4000);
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
    setRxMedicineName(COMMON_HOMEOPATHIC_REMEDIES[1]?.name || '');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Save: Ctrl+S, Cmd+S, or F2 (Standard Windows Clinic Keyboard)
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') || e.key === 'F2') {
        e.preventDefault();
        handleSave();
      }
      // Print Rx: Ctrl+P or Cmd+P
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handleOpenPrint('P');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [consultationFee, currentVisit, selectedPatient, printMode]);

  const handleRepeatRemedy = (rx: {
    medicineName: string;
    potency: string;
    prescription: string;
    tips: string;
    days: number;
    yesGenericName?: string;
  }) => {
    setRxMedicineName(rx.medicineName);
    setRxPotency(rx.potency);
    setRxPrescription(rx.prescription);
    setRxTips(rx.tips || 'Take dry on tongue, avoid strong smelling food 20m before/after');
    setRxDays(rx.days || 14);
    if (rx.yesGenericName) setRxGenericName(rx.yesGenericName);
  };

  const handleRepeatAllPreviousRx = () => {
    if (!lastVisit?.prescriptions?.length) return;
    lastVisit.prescriptions.forEach(rx => {
      addPrescription({
        medicineName: rx.medicineName,
        potency: rx.potency,
        prescription: rx.prescription,
        tips: rx.tips,
        days: rx.days,
        yesGenericName: rx.yesGenericName,
      });
    });
  };

  const handleSave = () => {
    const feeToCharge = Number(consultationFee) || 600;
    updateCurrentVisit({ 
      status: 'Completed',
      feesCharged: feeToCharge,
      caseHistory: {
        ...currentVisit.caseHistory,
        feesSpecialInstructionSos: `Consultation Fee: ₹${feeToCharge}`
      }
    });

    // Auto-sync consultation to personal Google Sheets CRM with full clinical totality
    const rxSummary = (currentVisit.prescriptions || []).map(r => `${r.medicineName} ${r.potency || ''}`.trim()).filter(Boolean).join(', ');
    const dosageSummary = (currentVisit.prescriptions || []).map(r => `${r.medicineName}: ${r.dosage || r.prescription || ''}`.trim()).filter(Boolean).join(' | ');
    const patientAddress = selectedPatient 
      ? [selectedPatient.houseNo, selectedPatient.streetBuilding, selectedPatient.villageArea, selectedPatient.city, selectedPatient.state].filter(Boolean).join(', ') || selectedPatient.address || '-' 
      : '-';

    const resolvedPrn = selectedPatient?.prn || currentVisit?.prn || '';
    const resolvedName = selectedPatient 
      ? [selectedPatient.title, selectedPatient.firstName, selectedPatient.middleName, selectedPatient.surname].filter(Boolean).map(s => String(s).trim()).filter(Boolean).join(' ')
      : (currentVisit?.prn || 'Patient');
    const visitNum = currentVisit?.visitNo || 1;
    const isNew = visitNum <= 1;
    const visitTypeStr = isNew ? 'New Client' : `Follow-up (Visit #${visitNum})`;

    pushEventToGoogleSheet('consultation', {
      dateTime: `${currentVisit.date} ${currentVisit.time}`,
      visitType: visitTypeStr,
      isNewClient: isNew,
      visitNo: visitNum,
      opdNo: currentVisit.opdNo || '',
      prn: resolvedPrn,
      patientName: resolvedName,
      fullName: resolvedName,
      age: selectedPatient?.age || '-',
      gender: selectedPatient?.gender || '-',
      phone: selectedPatient?.phone || '-',
      city: selectedPatient?.city || '-',
      address: patientAddress,
      bloodGroup: selectedPatient?.bloodGroup || '-',
      occupation: selectedPatient?.occupation || '-',
      maritalStatus: selectedPatient?.maritalStatus || '-',
      refBy: selectedPatient?.refByDoctor || 'SELF',
      chiefComplaints: currentVisit.caseHistory?.chiefComplaints || '-',
      associatedComplaints: currentVisit.caseHistory?.associatedComplaints || '-',
      familyHistory: currentVisit.caseHistory?.familyHistory || '-',
      diseaseHistoryAndPattern: currentVisit.caseHistory?.diseaseHistoryAndPattern || '-',
      ongoingMedicine: currentVisit.caseHistory?.ongoingMedicine || '-',
      sexualAndSurgicalHistory: currentVisit.caseHistory?.sexualAndSurgicalHistory || '-',
      turningAndTriggeringPoints: currentVisit.caseHistory?.turningAndTriggeringPoints || '-',
      physicalGenerals: currentVisit.physicalGenerals,
      mindLanguages: currentVisit.mindLanguages,
      prescriptions: rxSummary || '-',
      dosageInstructions: dosageSummary || currentVisit.caseHistory?.feesSpecialInstructionSos || '-',
      vitals: currentVisit.vitals,
      patientBehavior: currentVisit.vitals?.patientBehavior || '',
      caseBeforeTaking: currentVisit.vitals?.caseBeforeTaking || '',
      afterCaseTaking: currentVisit.caseHistory?.afterCaseTaking || '',
      instructionsToFollow: currentVisit.caseHistory?.instructionsToFollow || '',
      investigationDietAdvised: currentVisit.caseHistory?.investigationDietAdvised || '-',
      doctorNotes: currentVisit.doctorNotes || currentVisit.caseHistory?.remediesAndReviewCase || '-',
      summaryOfTheCase: currentVisit.caseHistory?.summaryOfTheCase || (currentVisit.symptoms || []).map(s => s.rubricName || s.symptom).join(', ') || '-',
      feesCharged: feeToCharge,
      audioTranscript: caseHistory?.audioTranscript || currentVisit.audioTranscript || currentVisit.caseHistory?.audioTranscript || '-'
    });

    // AUTOMATION #1: Queue WhatsApp Consultation Summary with 5-minute grace period
    if (selectedPatient && selectedPatient.phone) {
      scheduleConsultationSummary({
        clinicCode: user?.clinicCode || 'PEACE',
        visit: {
          ...currentVisit,
          status: 'Completed',
          feesCharged: feeToCharge
        },
        patient: selectedPatient,
        doctorName: user?.doctorName || user?.name,
        clinicName: user?.clinicName,
        website: user?.website,
        contactPhone: user?.phone,
        token: user?.token,
        delayMs: 300000 // 5 minutes grace period
      }).catch(err => {
        console.warn('[CasePaper] WhatsApp consultation summary queue notice:', err);
      });
    }

    // Immediately redirect to Daily OPD Register as requested
    setActiveTab('sheet');
  };

  const handleOpenPrint = (mode: 'P' | 'DR') => {
    setPrintMode(mode);
    setIsPrintModalOpen(true);
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1600px] mx-auto space-y-4">
      {saveToast && (
        <div className="bg-emerald-800 dark:bg-emerald-700 text-white px-4 py-2.5 rounded-lg shadow-sm flex items-center gap-2 text-xs font-medium">
          <Check className="w-4 h-4" />
          <span>Consultation case record saved successfully.</span>
        </div>
      )}

      {/* Top Consultation Card */}
      <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden transition-colors">
        {/* Main Header */}
        <div className="bg-slate-50 dark:bg-slate-800/80 px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-teal-800 dark:text-teal-400" />
              <h2 className="text-xs font-bold tracking-wide uppercase text-slate-900 dark:text-slate-100">
                Consultation Case Paper
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setIsAiVoiceModalOpen(true)}
              className="px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs rounded-md cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <Mic className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Voice Case Taking</span>
            </button>

            <button
              type="button"
              onClick={() => setIsHistoryModalOpen(true)}
              className={`px-2.5 py-1 border rounded-md font-semibold text-xs cursor-pointer flex items-center gap-1.5 transition-colors ${
                previousVisits.length > 0
                  ? 'bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200'
                  : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
              title="Review previous problems, symptoms, and prescribed medicines"
            >
              <History className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Previous History {previousVisits.length > 0 ? `(${previousVisits.length})` : ''}</span>
            </button>

            {selectedPatient && (
              <button
                type="button"
                onClick={() => openWhatsAppForPatient(selectedPatient)}
                className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 font-semibold text-xs rounded-md cursor-pointer flex items-center gap-1.5 transition-colors shadow-2xs"
                title="Open WhatsApp chat & review AI follow-up notes for this patient"
              >
                <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>WhatsApp Desk</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsExpressMode(prev => !prev)}
              className={`px-2.5 py-1 border rounded-md font-bold text-xs cursor-pointer flex items-center gap-1.5 transition-all shadow-2xs ${
                isExpressMode
                  ? 'bg-amber-400 hover:bg-amber-500 border-amber-500 text-slate-950 font-bold'
                  : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
              }`}
              title="Toggle High-Velocity Express Rx Mode (Simplified 2-minute OPD flow for busy clinics)"
            >
              <Zap className={`w-3.5 h-3.5 ${isExpressMode ? 'text-amber-950 fill-amber-950' : 'text-amber-600 dark:text-amber-400'}`} />
              <span>{isExpressMode ? '⚡ Express Rx Mode ON' : '⚡ Express Rx Mode'}</span>
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono text-slate-500 dark:text-slate-400">
            <span>Visit: <strong className="text-slate-900 dark:text-slate-100">{currentVisit.visitNo}</strong></span>
            <span>Date: <strong className="text-slate-800 dark:text-slate-200">{currentVisit.date}</strong></span>
            <span>Time: <strong className="text-slate-800 dark:text-slate-200">{currentVisit.time}</strong></span>
          </div>
        </div>

        {/* Patient Summary Header Row */}
        <div className="px-5 py-2.5 bg-slate-50/50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <PatientAvatar
              photoUrl={selectedPatient.photoUrl}
              name={`${selectedPatient.title} ${selectedPatient.firstName} ${selectedPatient.surname}`}
              size="sm"
            />
            <span className="text-slate-500 dark:text-slate-400">Patient:</span>
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {selectedPatient.title} {selectedPatient.firstName} {selectedPatient.middleName || ''} {selectedPatient.surname}
            </span>

            <span className="text-slate-400 dark:text-slate-600">•</span>
            <span className="text-slate-500 dark:text-slate-400">Age:</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedPatient.age} {selectedPatient.ageUnit}</span>

            <span className="text-slate-400 dark:text-slate-600">•</span>
            <span className="text-slate-500 dark:text-slate-400">Gender:</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{selectedPatient.gender}</span>

            <span className="text-slate-400 dark:text-slate-600">•</span>
            <span className="text-slate-500 dark:text-slate-400">PRN:</span>
            <span className="font-mono font-bold text-teal-900 dark:text-teal-300 bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
              {currentVisit.prn}
            </span>
          </div>

          <div className="text-slate-500 dark:text-slate-400 text-[11px] font-mono">
            Token: <strong className="text-slate-800 dark:text-slate-200">{currentVisit.opdNo || 'OPD-1'}</strong>
          </div>
        </div>

        {/* Vitals Ribbon */}
        <div className="px-5 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2.5 text-xs items-center transition-colors">
          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">BP (mmHg)</label>
            <input
              type="text"
              value={vitals.bpSys ? `${vitals.bpSys}/${vitals.bpDia}` : ''}
              onChange={e => {
                const parts = e.target.value.split('/');
                updateCurrentVisitVitals({
                  bpSys: parts[0] ? Number(parts[0]) : '',
                  bpDia: parts[1] ? Number(parts[1]) : '',
                });
              }}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 outline-hidden"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">Pulse (bpm)</label>
            <input
              type="number"
              value={vitals.pulseBpm || ''}
              onChange={e => updateCurrentVisitVitals({ pulseBpm: e.target.value ? Number(e.target.value) : '' })}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 outline-hidden"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">Height (cm)</label>
            <input
              type="number"
              value={vitals.heightCm || ''}
              onChange={e => updateCurrentVisitVitals({ heightCm: e.target.value ? Number(e.target.value) : '' })}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 outline-hidden"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">Weight (kg)</label>
            <input
              type="number"
              value={vitals.weightKg || ''}
              onChange={e => updateCurrentVisitVitals({ weightKg: e.target.value ? Number(e.target.value) : '' })}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 outline-hidden"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">BMI</label>
            <input
              type="text"
              readOnly
              value={vitals.bmi || '—'}
              className="w-full px-2 py-1 bg-slate-100 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-300"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">SpO2 (%)</label>
            <input
              type="number"
              value={vitals.spo2Pct || ''}
              onChange={e => updateCurrentVisitVitals({ spo2Pct: e.target.value ? Number(e.target.value) : '' })}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 outline-hidden"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">RR (/min)</label>
            <input
              type="number"
              value={vitals.rrBpm || ''}
              onChange={e => updateCurrentVisitVitals({ rrBpm: e.target.value ? Number(e.target.value) : '' })}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 outline-hidden"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">RBS (mg/dL)</label>
            <input
              type="number"
              value={vitals.bslR || ''}
              onChange={e => updateCurrentVisitVitals({ bslR: e.target.value ? Number(e.target.value) : '' })}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded font-mono font-semibold text-xs text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 outline-hidden"
            />
          </div>
        </div>

        {/* Before Case Taking Banner */}
        {vitals.caseBeforeTaking ? (
          <div className="px-5 py-2 bg-teal-50/70 dark:bg-teal-950/30 border-b border-teal-200/80 dark:border-teal-900/50 flex flex-wrap items-center justify-between gap-3 text-xs transition-colors">
            <div className="flex items-center gap-2">
              <span className="font-bold text-teal-900 dark:text-teal-300">
                Before Case Taking:
              </span>
              <span className="text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 px-2.5 py-1 rounded border border-teal-200 dark:border-teal-800 text-xs">
                {vitals.caseBeforeTaking}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Express Mode Notification Banner */}
      {isExpressMode && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <span className="text-base">⚡</span>
            <div>
              <span className="font-bold">High-Velocity Express Rx Mode Active:</span>
              <span className="ml-1 text-slate-600 dark:text-slate-400">Streamlined 2-minute flow for high-volume OPD clinics. Constitutional modules hidden for speed.</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsExpressMode(false)}
            className="text-xs font-bold text-teal-800 dark:text-teal-300 underline hover:text-teal-950 cursor-pointer"
          >
            Unlock All 12 Constitutional Modules ↗
          </button>
        </div>
      )}

      {/* Follow-Up Patient Previous Problems & Remedies Dossier */}
      {previousVisits.length > 0 && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-slate-900 dark:to-slate-900 rounded-xl border border-amber-200 dark:border-amber-900/60 p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/70 dark:border-slate-800 pb-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-bold">
                <History className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-xs uppercase tracking-wider text-slate-900 dark:text-slate-100">
                    Follow-Up Clinical File: Past Problems & Prescribed Remedies
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                    {previousVisits.length} {previousVisits.length === 1 ? 'Past Consultation' : 'Past Consultations'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Review previous complaints, vitals, and homeopathic remedies prescribed before consulting today.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsHistoryModalOpen(true)}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <span>View All Past Visits ({previousVisits.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {lastVisit && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
              {/* Previous Problem Faced */}
              <div className="md:col-span-6 bg-white dark:bg-slate-950 p-3 rounded-lg border border-amber-100 dark:border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                    Previous Problem Faced (Visit #{lastVisit.visitNo} • {lastVisit.date})
                  </span>
                  {lastVisit.vitals.weightKg && (
                    <span className="font-mono text-[10px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded">
                      Wt: {lastVisit.vitals.weightKg}kg • BP: {lastVisit.vitals.bpSys || '--'}/{lastVisit.vitals.bpDia || '--'}
                    </span>
                  )}
                </div>
                <p className="text-slate-800 dark:text-slate-200 line-clamp-3 font-medium leading-relaxed">
                  {lastVisit.caseHistory?.chiefComplaints || 'Routine follow-up case review.'}
                </p>
              </div>

              {/* Previous Medicine Prescribed */}
              <div className="md:col-span-6 bg-white dark:bg-slate-950 p-3 rounded-lg border border-teal-200 dark:border-teal-900/60 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-teal-800 dark:text-teal-400">
                    Prescribed Medicine / Remedy
                  </span>
                  {lastRx && (
                    <button
                      type="button"
                      onClick={() => handleRepeatRemedy(lastRx)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:text-teal-900 dark:hover:text-teal-200 cursor-pointer underline"
                      title="Repeat this remedy in your current prescription"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Repeat in Current Rx</span>
                    </button>
                  )}
                </div>

                {lastRx ? (
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                        {lastRx.medicineName}
                      </span>
                      <span className="font-mono font-bold text-[10px] bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 px-1.5 py-0.2 rounded border border-teal-200 dark:border-teal-800">
                        {lastRx.potency}
                      </span>
                      {lastRx.days && (
                        <span className="font-mono text-[10px] text-slate-400">
                          ({lastRx.days} days)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5">
                      {lastRx.prescription} {lastRx.tips ? `• ${lastRx.tips}` : ''}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">No remedy was recorded for this visit.</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Row 1: Complaints & Clinical Trajectory */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={isExpressMode ? "lg:col-span-12 space-y-3" : "lg:col-span-6 space-y-3"}>
          {/* Chief Complaints Box */}
          <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2 transition-colors">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
                Chief Complaints
              </div>
              <button
                type="button"
                onClick={handleAnalyzeAndSyncTimeline}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900 cursor-pointer transition-colors active:scale-95 shadow-2xs"
                title="Analyze complaints and constitutional notes to auto-populate timeline"
              >
                <Sparkles className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span>Analyze & Build Timeline</span>
              </button>
            </div>

            {timelineSyncNotice && (
              <div className="px-2.5 py-1.5 bg-teal-800 text-white rounded-md text-[11px] font-medium flex items-center justify-between animate-in fade-in duration-150">
                <span>{timelineSyncNotice}</span>
                <button
                  type="button"
                  onClick={() => setTimelineSyncNotice(null)}
                  className="text-teal-200 hover:text-white ml-2 text-xs cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            <textarea
              rows={4}
              value={caseHistory.chiefComplaints}
              onChange={e => updateHistory('chiefComplaints', e.target.value)}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden font-medium"
            />
          </div>

          {/* Associated Complaint & Observations */}
          <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-1.5 transition-colors">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
              Associated Complaints & Physical Observations
            </div>
            <textarea
              rows={3}
              value={caseHistory.associatedComplaints}
              onChange={e => updateHistory('associatedComplaints', e.target.value)}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden font-medium"
            />
          </div>

          {/* 3rd Card: After Case Taking */}
          {!isExpressMode && (
            <div className="bg-white dark:bg-slate-900 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-1.5 transition-colors">
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
                After Case Taking
              </div>
              <textarea
                rows={3}
                value={caseHistory.afterCaseTaking || ''}
                onChange={e => updateHistory('afterCaseTaking', e.target.value)}
                placeholder="Doctor observations and notes after case taking..."
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden font-medium resize-none"
              />
            </div>
          )}
        </div>

        {/* Right 6 cols: Patient Illness Trajectory (collapsed in Express mode) */}
        {!isExpressMode && (
          <div className="lg:col-span-6">
            <PatientTimelineTrajectory />
          </div>
        )}
      </div>

      {/* Row 2: Constitutional Case History Modules */}
      {!isExpressMode && (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3 transition-colors">
        <div className="flex flex-wrap items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5 gap-2">
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Constitutional Case Modules
            </span>

            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              <span className="text-slate-500 dark:text-slate-400">Mode:</span>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="caseTakingMode"
                  checked={caseHistory.caseTakingMode === 'R'}
                  onChange={() => updateHistory('caseTakingMode', 'R')}
                  className="text-teal-700 dark:text-teal-500"
                />
                <span>Repertory</span>
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="caseTakingMode"
                  checked={caseHistory.caseTakingMode === 'D'}
                  onChange={() => updateHistory('caseTakingMode', 'D')}
                  className="text-teal-700 dark:text-teal-500"
                />
                <span>Detail</span>
              </label>
            </div>
          </div>

          {/* Modal Action Triggers */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsPhysicalGeneralsOpen(true)}
              className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-md text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <HeartPulse className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Physical Generals</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMindLanguagesOpen(true)}
              className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-md text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <Brain className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>Mind & Disposition</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('repertory')}
              className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-md text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Radar Repertory ↗</span>
            </button>
          </div>
        </div>

        {/* 10 Clinical History Fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Ongoing Regular Medications
            </span>
            <textarea
              rows={3}
              value={caseHistory.ongoingMedicine}
              onChange={e => updateHistory('ongoingMedicine', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Family Medical History
            </span>
            <textarea
              rows={3}
              value={caseHistory.familyHistory}
              onChange={e => updateHistory('familyHistory', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Surgical & Past History
            </span>
            <textarea
              rows={3}
              value={caseHistory.sexualAndSurgicalHistory}
              onChange={e => updateHistory('sexualAndSurgicalHistory', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Disease Patterns & Relapses
            </span>
            <textarea
              rows={3}
              value={caseHistory.diseaseHistoryAndPattern}
              onChange={e => updateHistory('diseaseHistoryAndPattern', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Emotional Triggers & Stress Factors
            </span>
            <textarea
              rows={3}
              value={caseHistory.turningAndTriggeringPoints}
              onChange={e => updateHistory('turningAndTriggeringPoints', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Investigations & Diet Advised
            </span>
            <textarea
              rows={3}
              value={caseHistory.investigationDietAdvised}
              onChange={e => updateHistory('investigationDietAdvised', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Prescription Rationale
            </span>
            <textarea
              rows={3}
              value={caseHistory.medicinePrescribedNotes}
              onChange={e => updateHistory('medicinePrescribedNotes', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Rubrics & Clinical Gestures
            </span>
            <textarea
              rows={3}
              value={caseHistory.rubricAndGesture}
              onChange={e => updateHistory('rubricAndGesture', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Differential Diagnosis & Remedies
            </span>
            <textarea
              rows={3}
              value={caseHistory.remediesAndReviewCase}
              onChange={e => updateHistory('remediesAndReviewCase', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-md border border-slate-200 dark:border-slate-700/60 space-y-1">
            <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300 block truncate">
              Case Synthesis & Miasmatic Totality
            </span>
            <textarea
              rows={3}
              value={caseHistory.summaryOfTheCase}
              onChange={e => updateHistory('summaryOfTheCase', e.target.value)}
              className="w-full p-2 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
          </div>
        </div>

        {/* Voice Audio Transcript & Totality Card (Direct Sync with Google Sheets Column AF) */}
        <div className="bg-teal-50/50 dark:bg-slate-800/40 p-3 rounded-md border border-teal-200 dark:border-teal-800/60 space-y-2 mt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mic className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span className="font-bold text-xs text-teal-950 dark:text-teal-200">
                Voice Audio Transcript & Totality (Google Sheets Column AF)
              </span>
              {caseHistory.audioTranscript && caseHistory.audioTranscript !== '-' && (
                <span className="bg-teal-100 dark:bg-teal-900/60 text-teal-900 dark:text-teal-300 text-[10px] px-2 py-0.5 rounded font-mono font-medium">
                  {caseHistory.audioTranscript.length} chars
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsAiVoiceModalOpen(true)}
              className="px-2.5 py-1 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors shadow-2xs"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Voice Case Taking / Dictation</span>
            </button>
          </div>
          <textarea
            rows={3}
            value={caseHistory.audioTranscript || ''}
            onChange={e => updateHistory('audioTranscript', e.target.value)}
            className="w-full p-2.5 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
          />
        </div>
      </div>
      )}

      {/* Row 3: Medicine Prescription & Dispensing */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
              Prescription & Dispensing
            </span>

            <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-1 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!currentVisit.followUpDate}
                  onChange={e => {
                    if (e.target.checked) {
                      const next = new Date();
                      next.setDate(next.getDate() + 14);
                      updateCurrentVisit({ followUpDate: clinicDate(next) });
                    } else {
                      updateCurrentVisit({ followUpDate: '' });
                    }
                  }}
                  className="rounded text-teal-700 dark:text-teal-500"
                />
                <span>Follow-Up Date:</span>
              </label>
              <input
                type="date"
                value={currentVisit.followUpDate || ''}
                onChange={e => updateCurrentVisit({ followUpDate: e.target.value })}
                className="p-1 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 font-mono outline-hidden"
              />
            </div>
          </div>

          {/* Language selector */}
          <div className="flex items-center gap-3 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 dark:text-slate-400">Rx Language:</span>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="prescriptionLang"
                checked={currentVisit.prescriptionLanguage === 'English'}
                onChange={() => updateCurrentVisit({ prescriptionLanguage: 'English' })}
                className="text-teal-700 dark:text-teal-500"
              />
              <span>English</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="prescriptionLang"
                checked={currentVisit.prescriptionLanguage === 'Marathi'}
                onChange={() => updateCurrentVisit({ prescriptionLanguage: 'Marathi' })}
                className="text-teal-700 dark:text-teal-500"
              />
              <span>मराठी</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="prescriptionLang"
                checked={currentVisit.prescriptionLanguage === 'Hindi'}
                onChange={() => updateCurrentVisit({ prescriptionLanguage: 'Hindi' })}
                className="text-teal-700 dark:text-teal-500"
              />
              <span>हिंदी</span>
            </label>
          </div>
        </div>

        {/* Quick Add Medicine Bar */}
        <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs transition-colors">
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">Remedy Name</label>
            <input
              type="text"
              list="remedies-list"
              value={rxMedicineName}
              onChange={e => setRxMedicineName(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 font-semibold focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
            <datalist id="remedies-list">
              {COMMON_HOMEOPATHIC_REMEDIES.map(r => (
                <option key={r.name} value={r.name}>{r.indications}</option>
              ))}
            </datalist>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">Potency</label>
            <select
              value={rxPotency}
              onChange={e => setRxPotency(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-mono font-semibold focus:border-teal-700 dark:focus:border-teal-500 outline-hidden cursor-pointer"
            >
              {COMMON_POTENCIES.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            {/* Quick Potency Pills */}
            <div className="flex items-center gap-1 mt-1.5 overflow-x-auto">
              {['30C', '200C', '1M', '10M', '0/1 LM'].map(pot => (
                <button
                  key={pot}
                  type="button"
                  onClick={() => setRxPotency(pot)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-all active:scale-[0.95] ${
                    rxPotency === pot
                      ? 'bg-teal-800 text-white dark:bg-teal-600 shadow-2xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:border-teal-500'
                  }`}
                >
                  {pot}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">Prescription / Dosage</label>
            <input
              type="text"
              value={rxPrescription}
              onChange={e => setRxPrescription(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
            {/* Quick Dosage Presets */}
            <div className="flex items-center gap-1 mt-1.5 overflow-x-auto">
              {[
                { label: 'Morning Only', val: '4 globules in morning on empty stomach' },
                { label: 'BD (Twice)', val: '4 globules morning and night' },
                { label: 'TDS (Thrice)', val: '4 globules morning, afternoon, night' }
              ].map(d => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => setRxPrescription(d.val)}
                  className="px-1.5 py-0.5 bg-white dark:bg-slate-900 hover:bg-slate-50 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium whitespace-nowrap cursor-pointer active:scale-[0.95] transition-all"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">Regimen / Instructions</label>
            <input
              type="text"
              value={rxTips}
              onChange={e => setRxTips(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden"
            />
            <div className="flex items-center gap-1 mt-1.5">
              {[
                { label: 'Dry on tongue', val: 'Take dry on tongue, avoid strong smells' },
                { label: 'In Water', val: '1 spoonful in 1/4th cup water' }
              ].map(tip => (
                <button
                  key={tip.label}
                  type="button"
                  onClick={() => setRxTips(tip.val)}
                  className="px-1.5 py-0.5 bg-white dark:bg-slate-900 hover:bg-slate-50 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-medium whitespace-nowrap cursor-pointer active:scale-[0.95] transition-all"
                >
                  {tip.label}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-1">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">Days</label>
            <input
              type="number"
              value={rxDays}
              onChange={e => setRxDays(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-mono font-semibold focus:border-teal-700 dark:focus:border-teal-500 outline-hidden text-center"
            />
            {/* Quick Duration Chips */}
            <div className="flex items-center justify-between gap-1 mt-1.5">
              {[3, 7, 14, 21].map(days => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setRxDays(days)}
                  className={`px-1 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-all active:scale-[0.95] ${
                    rxDays === days
                      ? 'bg-teal-800 text-white dark:bg-teal-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-1">
            <button
              type="button"
              onClick={handleAddPrescription}
              className="w-full py-2 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 active:scale-[0.97] text-white rounded-lg text-xs font-bold cursor-pointer transition-all shadow-xs"
            >
              Add Rx
            </button>
          </div>
        </div>

        {/* Prescription Table */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider">
                <th className="py-2 px-3">Remedy & Potency</th>
                <th className="py-2 px-3">Prescription</th>
                <th className="py-2 px-3">Regimen</th>
                <th className="py-2 px-3">Days</th>
                <th className="py-2 px-3">Category</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {currentVisit.prescriptions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400 dark:text-slate-500">
                    No remedies added yet. Use the bar above to prescribe remedies.
                  </td>
                </tr>
              ) : (
                currentVisit.prescriptions.map(rx => (
                  <tr key={rx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      <span>{rx.medicineName}</span>{' '}
                      <span className="font-mono text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 px-1.5 py-0.2 rounded border border-teal-200 dark:border-teal-800/60 text-[10px] ml-1">
                        {rx.potency}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200">{rx.prescription}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 text-[11px]">{rx.tips}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 dark:text-slate-200">{rx.days}</td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 italic text-[11px]">{rx.yesGenericName || 'Homeopathic'}</td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => deletePrescription(rx.id)}
                        className="text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 rounded cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Instructions to Follow */}
        <div className="bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700/60 space-y-1.5 transition-colors mt-3">
          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
            Instructions to Follow
          </div>
          <textarea
            rows={2}
            value={caseHistory.instructionsToFollow || ''}
            onChange={e => updateHistory('instructionsToFollow', e.target.value)}
            placeholder="Dietary instructions, regimen, precautions, or special advice to follow..."
            className="w-full p-2.5 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-xs rounded border border-slate-300 dark:border-slate-700 focus:border-teal-700 dark:focus:border-teal-500 outline-hidden font-medium resize-none"
          />
        </div>
      </div>

      {/* Sticky Floating Clinical Action Dock */}
      <div className="sticky bottom-3 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-3 px-4 rounded-xl border border-slate-200/90 dark:border-slate-800/90 shadow-xl flex flex-wrap items-center justify-between gap-3 transition-all">
        <div className="flex items-center gap-3 text-xs">
          {/* Print Copy Selector */}
          <div className="flex items-center gap-2 bg-slate-100/90 dark:bg-slate-800/90 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80">
            <span className="text-slate-400 dark:text-slate-400 font-semibold text-[11px] uppercase tracking-wider">Print:</span>
            <label className="flex items-center gap-1.5 cursor-pointer hover:text-teal-700 dark:hover:text-teal-300 transition-colors">
              <input
                type="radio"
                name="printModeRadio"
                checked={printMode === 'P'}
                onChange={() => setPrintMode('P')}
                className="text-teal-700 dark:text-teal-500 accent-teal-700 dark:accent-teal-500 cursor-pointer"
              />
              <span className="font-semibold">Patient</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer hover:text-teal-700 dark:hover:text-teal-300 transition-colors">
              <input
                type="radio"
                name="printModeRadio"
                checked={printMode === 'DR'}
                onChange={() => setPrintMode('DR')}
                className="text-teal-700 dark:text-teal-500 accent-teal-700 dark:accent-teal-500 cursor-pointer"
              />
              <span className="font-semibold">Doctor</span>
            </label>
          </div>

          {/* Consultation Fee Input */}
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Fee:</span>
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 font-mono">₹</span>
            <input
              type="number"
              value={consultationFee}
              onChange={e => setConsultationFee(Number(e.target.value) || 0)}
              className="w-16 px-1.5 py-0.5 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded text-right focus:border-teal-600 focus:outline-hidden"
            />
          </div>

          {/* Repeat Previous Visit Remedies (1-Click) */}
          {lastVisit?.prescriptions && lastVisit.prescriptions.length > 0 && (
            <button
              type="button"
              onClick={handleRepeatAllPreviousRx}
              className="px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/80 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-all active:scale-[0.97]"
              title={`Repeat all ${lastVisit.prescriptions.length} remedy(s) from visit #${lastVisit.visitNo || ''}`}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Repeat Last Rx ({lastVisit.prescriptions.length})</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('repertory')}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-all active:scale-[0.97]"
            title="Open Kentian Radar Repertory Analysis"
          >
            <Brain className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            <span className="hidden sm:inline">Radar Repertory</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenPrint(printMode)}
            className="px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-all active:scale-[0.97] shadow-2xs"
            title="Print Prescription (Shortcut: Ctrl+P / ⌘P)"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
            <span>Print Rx</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 dark:bg-slate-700 rounded text-slate-500 dark:text-slate-300 border border-slate-200 dark:border-slate-600">
              Ctrl+P
            </kbd>
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-2 transition-all shadow-md active:scale-[0.97]"
            title="Save case record, sync, and return to Daily OPD Register (Shortcut: Ctrl+S / ⌘S or F2)"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Case Record</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-emerald-800/60 dark:bg-emerald-700/60 rounded text-emerald-100 border border-emerald-600/40">
              Ctrl+S / F2
            </kbd>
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

      <PatientPastHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
        onRepeatRemedy={handleRepeatRemedy}
      />
    </div>
  );
};
