import React, { useState, useMemo, useRef } from 'react';
import { useClinic } from '../context/ClinicContext';
import { TimelineNode, LifePhaseStage } from '../types';
import { analyzeCaseForTimeline, DetectedMilestone } from '../services/caseTimelineSynthesizer';
import { 
  History, 
  Plus, 
  Trash2, 
  Calendar, 
  Pill, 
  Check, 
  Clock, 
  ChevronRight, 
  ChevronLeft,
  X, 
  AlertCircle, 
  Activity, 
  Filter,
  Stethoscope,
  Sparkles,
  RefreshCw,
  GitCommit,
  List
} from 'lucide-react';

interface LifePhaseConfig {
  id: LifePhaseStage;
  label: string;
  icon: string;
  defaultAge: string;
  badgeColor: string;
  dotColor: string;
  dotSolidColor: string;
  dotBorderColor: string;
  dotHaloColor: string;
  stemColor: string;
  hint: string;
}

const LIFE_PHASES: LifePhaseConfig[] = [
  { 
    id: 'Prenatal', 
    label: 'Prenatal / In Womb', 
    icon: '🤰', 
    defaultAge: '0', 
    badgeColor: 'bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-800/60',
    dotColor: 'bg-purple-600 ring-2 ring-purple-200 dark:ring-purple-900',
    dotSolidColor: 'bg-purple-600 dark:bg-purple-400',
    dotBorderColor: 'border-purple-300 dark:border-purple-700',
    dotHaloColor: 'ring-purple-400/40',
    stemColor: 'bg-purple-400 dark:bg-purple-600',
    hint: 'Maternal grief, frights, shocks, or illness during pregnancy' 
  },
  { 
    id: 'Birth / Infancy', 
    label: 'Infancy (0 - 2 Y)', 
    icon: '👶', 
    defaultAge: '1', 
    badgeColor: 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800/60',
    dotColor: 'bg-blue-600 ring-2 ring-blue-200 dark:ring-blue-900',
    dotSolidColor: 'bg-blue-600 dark:bg-blue-400',
    dotBorderColor: 'border-blue-300 dark:border-blue-700',
    dotHaloColor: 'ring-blue-400/40',
    stemColor: 'bg-blue-400 dark:bg-blue-600',
    hint: 'Birth trauma, delayed milestones, teething troubles, early vaccines' 
  },
  { 
    id: 'Childhood', 
    label: 'Childhood (3 - 12 Y)', 
    icon: '🧒', 
    defaultAge: '7', 
    badgeColor: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/60',
    dotColor: 'bg-sky-600 ring-2 ring-sky-200 dark:ring-sky-900',
    dotSolidColor: 'bg-sky-500 dark:bg-sky-400',
    dotBorderColor: 'border-sky-300 dark:border-sky-700',
    dotHaloColor: 'ring-sky-400/40',
    stemColor: 'bg-sky-400 dark:bg-sky-600',
    hint: 'School fears, suppressed skin eruptions, worms, family conflicts' 
  },
  { 
    id: 'Puberty / Adolescence', 
    label: 'Adolescence (13 - 19 Y)', 
    icon: '🎒', 
    defaultAge: '15', 
    badgeColor: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
    dotColor: 'bg-amber-600 ring-2 ring-amber-200 dark:ring-amber-900',
    dotSolidColor: 'bg-amber-500 dark:bg-amber-400',
    dotBorderColor: 'border-amber-300 dark:border-amber-700',
    dotHaloColor: 'ring-amber-400/40',
    stemColor: 'bg-amber-400 dark:bg-amber-600',
    hint: 'Hormonal onset, suppressed grief, heartbreak, academic anxiety' 
  },
  { 
    id: 'Early Adulthood', 
    label: 'Early Adulthood (20 - 35 Y)', 
    icon: '💼', 
    defaultAge: '26', 
    badgeColor: 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800/60',
    dotColor: 'bg-teal-600 ring-2 ring-teal-200 dark:ring-teal-900',
    dotSolidColor: 'bg-teal-600 dark:bg-teal-400',
    dotBorderColor: 'border-teal-300 dark:border-teal-700',
    dotHaloColor: 'ring-teal-400/40',
    stemColor: 'bg-teal-400 dark:bg-teal-600',
    hint: 'Career stress, marital conflicts, financial shock, relocations' 
  },
  { 
    id: 'Middle Age', 
    label: 'Middle Age (36 - 55 Y)', 
    icon: '🏡', 
    defaultAge: '45', 
    badgeColor: 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/60',
    dotColor: 'bg-indigo-600 ring-2 ring-indigo-200 dark:ring-indigo-900',
    dotSolidColor: 'bg-indigo-600 dark:bg-indigo-400',
    dotBorderColor: 'border-indigo-300 dark:border-indigo-700',
    dotHaloColor: 'ring-indigo-400/40',
    stemColor: 'bg-indigo-400 dark:bg-indigo-600',
    hint: 'Midlife burnout, family bereavement, menopause, physical overstrain' 
  },
  { 
    id: 'Senior Years', 
    label: 'Senior Years (56+ Y)', 
    icon: '🧓', 
    defaultAge: '62', 
    badgeColor: 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700',
    dotColor: 'bg-slate-600 ring-2 ring-slate-200 dark:ring-slate-800',
    dotSolidColor: 'bg-slate-600 dark:bg-slate-400',
    dotBorderColor: 'border-slate-300 dark:border-slate-700',
    dotHaloColor: 'ring-slate-400/40',
    stemColor: 'bg-slate-400 dark:bg-slate-600',
    hint: 'Retirement, loneliness, chronic degenerative changes' 
  },
  { 
    id: 'Trigger', 
    label: 'Exciting Cause / Trigger', 
    icon: '⚡', 
    defaultAge: '', 
    badgeColor: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/60',
    dotColor: 'bg-rose-600 ring-2 ring-rose-200 dark:ring-rose-900',
    dotSolidColor: 'bg-rose-500 dark:bg-rose-400',
    dotBorderColor: 'border-rose-300 dark:border-rose-700',
    dotHaloColor: 'ring-rose-400/40',
    stemColor: 'bg-rose-400 dark:bg-rose-600',
    hint: 'Immediate triggering incident that provoked the current chief complaint' 
  },
];

interface FormattedTimelineItem {
  id: string;
  type: 'life_incident' | 'visit';
  phase: string;
  phaseIcon: string;
  badgeStyle: string;
  dotColor: string;
  dotSolidColor: string;
  dotBorderColor: string;
  dotHaloColor: string;
  stemColor: string;
  age: string;
  year: string;
  title: string;
  incidentText: string;
  remedy?: string;
  outcome?: string;
  vitals?: string;
  isCurrentVisit?: boolean;
}

export const PatientTimelineTrajectory: React.FC = () => {
  const { currentVisit, selectedPatient, visits, updateCurrentVisitMatrix, setCurrentVisitId } = useClinic();
  
  // UI States
  const [filter, setFilter] = useState<'all' | 'incidents' | 'visits'>('all');
  const [viewMode, setViewMode] = useState<'scale' | 'list'>('scale');
  const [isAdding, setIsAdding] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Horizontal Scroll Reference
  const timelineScrollRef = useRef<HTMLDivElement>(null);

  // Case Analysis States
  const [analyzedMilestones, setAnalyzedMilestones] = useState<DetectedMilestone[]>([]);
  const [selectedDetectedIds, setSelectedDetectedIds] = useState<Set<string>>(new Set());
  const [isReviewingAnalysis, setIsReviewingAnalysis] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Form States
  const patientAge = selectedPatient?.age ? Number(selectedPatient.age) : 28;
  const currentYear = new Date().getFullYear();

  const [formPhase, setFormPhase] = useState<LifePhaseStage>('Childhood');
  const [formAge, setFormAge] = useState<string>('7');
  const [formYear, setFormYear] = useState<string>(() => String(currentYear - (patientAge - 7)));
  const [formIncident, setFormIncident] = useState<string>('');

  // Horizontal Scroll Handlers
  const handleScroll = (direction: 'left' | 'right') => {
    if (timelineScrollRef.current) {
      const scrollAmount = 320;
      timelineScrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth',
      });
    }
  };

  // Auto-analyze case taking notes
  const handleRunAnalysis = () => {
    if (!currentVisit || !selectedPatient) return;
    setIsAnalyzing(true);
    
    setTimeout(() => {
      const result = analyzeCaseForTimeline({
        patientAge,
        chiefComplaints: currentVisit.caseHistory?.chiefComplaints,
        associatedComplaints: currentVisit.caseHistory?.associatedComplaints,
        diseaseHistoryAndPattern: currentVisit.caseHistory?.diseaseHistoryAndPattern,
        turningAndTriggeringPoints: currentVisit.caseHistory?.turningAndTriggeringPoints,
        sexualAndSurgicalHistory: currentVisit.caseHistory?.sexualAndSurgicalHistory,
        familyHistory: currentVisit.caseHistory?.familyHistory,
        ongoingMedicine: currentVisit.caseHistory?.ongoingMedicine,
        mindLanguages: currentVisit.mindLanguages,
        existingTimeline: currentVisit.functionalMatrix?.timeline || [],
      });

      setIsAnalyzing(false);

      if (result.detectedMilestones.length === 0) {
        setToastMessage('No chronological milestones detected. Enter notes in Chief Complaints, Disease History, or Turning Points first.');
        setTimeout(() => setToastMessage(null), 4000);
        return;
      }

      setAnalyzedMilestones(result.detectedMilestones);
      const freshIds = new Set(
        result.detectedMilestones.filter(m => !m.isAlreadyOnTimeline).map(m => m.id)
      );
      if (freshIds.size === 0) {
        result.detectedMilestones.forEach(m => freshIds.add(m.id));
      }
      setSelectedDetectedIds(freshIds);
      setIsReviewingAnalysis(true);
      setIsAdding(false);
    }, 200);
  };

  // Apply selected analyzed milestones to timeline
  const handleApplyAnalyzedMilestones = (replaceWhole: boolean = false) => {
    const toApply = analyzedMilestones.filter(m => selectedDetectedIds.has(m.id));
    if (toApply.length === 0) {
      setToastMessage('Please select at least one milestone to apply.');
      setTimeout(() => setToastMessage(null), 3000);
      return;
    }

    const currentTimeline = currentVisit?.functionalMatrix?.timeline || [];
    let updated: TimelineNode[] = [];

    if (replaceWhole) {
      updated = toApply.map(m => ({
        id: m.id,
        age: m.age,
        year: m.year,
        stage: m.stage,
        history: m.history,
      }));
    } else {
      const existingIds = new Set(currentTimeline.map(t => t.id));
      const freshNodes: TimelineNode[] = toApply
        .filter(m => !existingIds.has(m.id))
        .map(m => ({
          id: m.id,
          age: m.age,
          year: m.year,
          stage: m.stage,
          history: m.history,
        }));
      updated = [...currentTimeline, ...freshNodes];
    }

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
    setIsReviewingAnalysis(false);
    setToastMessage(`✨ Added ${toApply.length} milestone${toApply.length > 1 ? 's' : ''} to timeline!`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Handle phase selection in quick form
  const handleSelectPhase = (phase: LifePhaseConfig) => {
    setFormPhase(phase.id);
    let targetAge = Number(phase.defaultAge) || patientAge;
    if (phase.id === 'Trigger') {
      targetAge = patientAge;
    }
    setFormAge(String(targetAge));
    setFormYear(String(currentYear - (patientAge - targetAge)));
  };

  // Keep Age and Year synchronized
  const handleAgeChange = (val: string) => {
    setFormAge(val);
    const num = Number(val);
    if (!isNaN(num) && num >= 0 && num <= 120) {
      setFormYear(String(currentYear - (patientAge - num)));
    }
  };

  const handleYearChange = (val: string) => {
    setFormYear(val);
    const yr = Number(val);
    if (!isNaN(yr) && yr >= 1920 && yr <= currentYear + 1) {
      setFormAge(String(Math.max(0, patientAge - (currentYear - yr))));
    }
  };

  // Helper to safely format vitals without empty ghosts
  const formatVitals = (v: any) => {
    if (!v) return undefined;
    const parts: string[] = [];
    if (v.bpSys && v.bpDia) parts.push(`BP ${v.bpSys}/${v.bpDia}`);
    if (v.weightKg) parts.push(`Wt ${v.weightKg}kg`);
    if (v.pulseBpm) parts.push(`Pulse ${v.pulseBpm}bpm`);
    if (v.bslR) parts.push(`BSL ${v.bslR}`);
    return parts.length > 0 ? parts.join(' • ') : undefined;
  };

  // 1. Gather patient visits
  const patientVisits = useMemo(() => {
    if (!selectedPatient) return [];
    return visits
      .filter(v => v.patientId === selectedPatient.id)
      .sort((a, b) => (a.visitNo || 0) - (b.visitNo || 0));
  }, [visits, selectedPatient]);

  // 2. Build unified chronological stream: Life Incidents + Consultations
  const unifiedStream: FormattedTimelineItem[] = useMemo(() => {
    const items: FormattedTimelineItem[] = [];

    // A. Registered Life Incidents from currentVisit.functionalMatrix.timeline
    const rawTimeline = currentVisit?.functionalMatrix?.timeline || [];
    rawTimeline.forEach(tl => {
      const phaseConfig = LIFE_PHASES.find(p => p.id === tl.stage) || LIFE_PHASES[2];
      items.push({
        id: tl.id,
        type: 'life_incident',
        phase: tl.stage,
        phaseIcon: phaseConfig.icon,
        badgeStyle: phaseConfig.badgeColor,
        dotColor: phaseConfig.dotColor,
        dotSolidColor: phaseConfig.dotSolidColor,
        dotBorderColor: phaseConfig.dotBorderColor,
        dotHaloColor: phaseConfig.dotHaloColor,
        stemColor: phaseConfig.stemColor,
        age: tl.age,
        year: tl.year,
        title: `${phaseConfig.icon} ${phaseConfig.label} (Age ${tl.age})`,
        incidentText: tl.history,
      });
    });

    // B. Clinical OPD Consultations
    patientVisits.forEach(v => {
      const isCur = v.id === currentVisit?.id;
      const isInitial = v.visitNo === 1;
      const visitYear = v.date ? v.date.split('-')[0] : String(currentYear);
      const approxAge = String(patientAge);

      const remediesSummary = v.prescriptions && v.prescriptions.length > 0
        ? v.prescriptions.map(p => `${p.medicineName} ${p.potency}`).join(', ')
        : undefined;

      items.push({
        id: v.id,
        type: 'visit',
        phase: isInitial ? 'Initial Visit' : 'Follow-up',
        phaseIcon: '🩺',
        badgeStyle: isCur
          ? 'bg-teal-100 dark:bg-teal-900/80 text-teal-950 dark:text-teal-100 border-teal-400 dark:border-teal-600'
          : isInitial 
            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800/60'
            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
        dotColor: isCur ? 'bg-teal-500 ring-4 ring-teal-200 dark:ring-teal-900 scale-125' : 'bg-emerald-600 ring-2 ring-emerald-200 dark:ring-emerald-900',
        dotSolidColor: isCur ? 'bg-teal-500 dark:bg-teal-400' : 'bg-emerald-600 dark:bg-emerald-400',
        dotBorderColor: isCur ? 'border-teal-400 dark:border-teal-500' : 'border-emerald-300 dark:border-emerald-700',
        dotHaloColor: isCur ? 'ring-teal-400/50' : 'ring-emerald-400/40',
        stemColor: isCur ? 'bg-teal-500 dark:bg-teal-400' : 'bg-emerald-400 dark:bg-emerald-600',
        age: approxAge,
        year: visitYear,
        title: isInitial ? `OPD Visit #1 (Initial Case)` : `OPD Visit #${v.visitNo} (Follow-up)`,
        incidentText: v.caseHistory?.chiefComplaints || 'Consultation case record',
        remedy: remediesSummary,
        outcome: v.caseHistory?.remediesAndReviewCase,
        vitals: formatVitals(v.vitals),
        isCurrentVisit: isCur,
      });
    });

    // Sort chronologically: by Age / Year ascending (earliest life incidents first)
    return items.sort((a, b) => {
      const ageA = parseFloat(a.age) || 0;
      const ageB = parseFloat(b.age) || 0;
      if (ageA !== ageB) return ageA - ageB;

      const yearA = parseInt(a.year || '0', 10);
      const yearB = parseInt(b.year || '0', 10);
      if (yearA !== yearB) return yearA - yearB;

      // Life incidents before clinical visit at same age
      if (a.type !== b.type) return a.type === 'life_incident' ? -1 : 1;
      return 0;
    });
  }, [currentVisit, patientVisits, selectedPatient, patientAge, currentYear]);

  // Filtered items
  const filteredItems = useMemo(() => {
    if (filter === 'incidents') return unifiedStream.filter(i => i.type === 'life_incident');
    if (filter === 'visits') return unifiedStream.filter(i => i.type === 'visit');
    return unifiedStream;
  }, [unifiedStream, filter]);

  // Save new life phase incident
  const handleRegisterIncident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formIncident.trim()) return;

    const newMilestone: TimelineNode = {
      id: `tl-${Date.now()}`,
      age: formAge || String(patientAge),
      year: formYear || String(currentYear),
      stage: formPhase,
      history: formIncident.trim(),
    };

    const currentTimeline = currentVisit?.functionalMatrix?.timeline || [];
    const updated = [...currentTimeline, newMilestone];
    updateCurrentVisitMatrix({ timeline: updated });

    setToastMessage(`Registered incident for ${formPhase} (Age ${formAge}) on timeline!`);
    setTimeout(() => setToastMessage(null), 3000);

    setFormIncident('');
    setIsAdding(false);
  };

  // Delete life phase incident
  const handleDeleteIncident = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const currentTimeline = currentVisit?.functionalMatrix?.timeline || [];
    const updated = currentTimeline.filter(m => m.id !== id);
    updateCurrentVisitMatrix({ timeline: updated });
  };

  // Reusable Milestone Clinical Card
  const renderMilestoneCard = (item: FormattedTimelineItem, isVerticalList: boolean = false) => {
    return (
      <div
        key={item.id}
        className={`w-full p-3 rounded-xl border transition-all text-left relative ${
          item.isCurrentVisit
            ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-400/80 dark:border-teal-600 shadow-sm ring-1 ring-teal-400/30'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-teal-400/50 dark:hover:border-teal-600/50 shadow-2xs hover:shadow-md'
        } ${isVerticalList ? '' : 'max-h-[160px] overflow-y-auto scrollbar-thin'}`}
      >
        {/* Header Row */}
        <div className="flex items-center justify-between gap-1.5 mb-1.5">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <span className="font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
              Age {item.age} • {item.year}
            </span>

            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border truncate ${item.badgeStyle}`}>
              {item.phaseIcon} {item.phase}
            </span>

            {item.isCurrentVisit && (
              <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-teal-800 dark:bg-teal-600 text-white font-bold shrink-0">
                Active Case
              </span>
            )}
          </div>

          <div className="shrink-0">
            {item.type === 'life_incident' ? (
              <button
                type="button"
                onClick={(e) => handleDeleteIncident(item.id, e)}
                className="text-slate-300 dark:text-slate-600 hover:text-rose-600 dark:hover:text-rose-400 p-1 rounded-md cursor-pointer transition-colors"
                title="Delete this incident"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCurrentVisitId(item.id)}
                className="text-[10px] text-teal-800 dark:text-teal-400 font-bold hover:underline cursor-pointer flex items-center gap-0.5"
                title="Switch to this consultation case"
              >
                <span>Open Case</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Narrative Summary */}
        <p className="text-xs text-slate-800 dark:text-slate-200 font-medium leading-relaxed">
          {item.incidentText}
        </p>

        {/* Prescribed Remedy Badge (for OPD visits) */}
        {item.remedy && (
          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-1.5 text-xs">
            <div className="inline-flex items-center gap-1 text-teal-900 dark:text-teal-300 font-bold bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded-md border border-teal-200/80 dark:border-teal-800/80 text-[10px] max-w-full truncate">
              <Pill className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="truncate">{item.remedy}</span>
            </div>

            {item.outcome && (
              <span className="text-[10px] text-slate-500 dark:text-slate-400 italic truncate max-w-[130px]" title={item.outcome}>
                {item.outcome}
              </span>
            )}
          </div>
        )}

        {/* Vitals Pill (ONLY when actual vitals exist) */}
        {item.vitals && (
          <div className="mt-1.5 inline-flex items-center gap-1 text-[9px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100/70 dark:bg-slate-800/60 px-1.5 py-0.5 rounded border border-slate-200/60 dark:border-slate-700/60">
            <Activity className="w-2.5 h-2.5 text-slate-400 shrink-0" />
            <span>{item.vitals}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs flex flex-col h-full space-y-3 transition-colors">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/60 flex items-center justify-center text-teal-800 dark:text-teal-300 font-bold">
            <History className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
                Life Phase & Incident Timeline
              </span>
              <span className="text-[10px] font-mono font-bold px-2 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                {unifiedStream.length} Events
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Chronological horizontal trajectory & clinical milestones
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRunAnalysis}
            disabled={isAnalyzing}
            className="px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer bg-teal-50 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900 active:scale-[0.98]"
            title="Analyze Chief Complaints, Associated Complaints & Constitutional Modules to extract life milestones"
          >
            {isAnalyzing ? (
              <RefreshCw className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            )}
            <span>{isAnalyzing ? 'Analyzing Case...' : 'Auto-Analyze Case'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsAdding(!isAdding);
              setIsReviewingAnalysis(false);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
              isAdding 
                ? 'bg-slate-800 dark:bg-slate-700 text-white' 
                : 'bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white'
            }`}
          >
            {isAdding ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{isAdding ? 'Close' : 'Manual Entry'}</span>
          </button>
        </div>
      </div>

      {/* Toast Alert */}
      {toastMessage && (
        <div className="px-3 py-2 bg-emerald-700 text-white text-xs font-medium rounded-lg flex items-center gap-2 animate-in fade-in duration-150">
          <Check className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Detected Milestones Analysis Review Drawer */}
      {isReviewingAnalysis && (
        <div className="p-3.5 bg-teal-50/80 dark:bg-slate-950 border border-teal-300 dark:border-teal-700/80 rounded-xl space-y-3 animate-in fade-in duration-150 shadow-xs">
          <div className="flex items-center justify-between border-b border-teal-200/80 dark:border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <span>Case Analysis: {analyzedMilestones.length} Milestone{analyzedMilestones.length > 1 ? 's' : ''} Detected</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-bold">
                    {analyzedMilestones.filter(m => !m.isAlreadyOnTimeline).length} New
                  </span>
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Synthesized from Chief Complaints, Associated Complaints & Constitutional Case notes
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsReviewingAnalysis(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* List of Detected Milestones */}
          <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
            {analyzedMilestones.map((milestone) => {
              const phase = LIFE_PHASES.find(p => p.id === milestone.stage) || LIFE_PHASES[2];
              const isChecked = selectedDetectedIds.has(milestone.id);
              return (
                <div
                  key={milestone.id}
                  onClick={() => {
                    const next = new Set(selectedDetectedIds);
                    if (next.has(milestone.id)) next.delete(milestone.id);
                    else next.add(milestone.id);
                    setSelectedDetectedIds(next);
                  }}
                  className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-all flex items-start gap-2.5 ${
                    isChecked
                      ? 'bg-white dark:bg-slate-900 border-teal-500 shadow-2xs'
                      : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {}}
                    className="mt-0.5 rounded text-teal-700 focus:ring-teal-500 cursor-pointer"
                  />
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[10px] px-2 py-0.2 rounded-full font-bold border ${phase.badgeColor}`}>
                        {phase.icon} {phase.id}
                      </span>
                      <span className="font-mono font-bold text-[11px] text-slate-700 dark:text-slate-300">
                        Age {milestone.age} • {milestone.year}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-medium">
                        {milestone.source}
                      </span>
                      {milestone.isAlreadyOnTimeline && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          Already on timeline
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-800 dark:text-slate-200 font-medium leading-relaxed">
                      {milestone.history}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-teal-200/80 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {selectedDetectedIds.size} of {analyzedMilestones.length} selected
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsReviewingAnalysis(false)}
                className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleApplyAnalyzedMilestones(false)}
                className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Add Selected ({selectedDetectedIds.size}) to Timeline</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fast Life Phase Registration Form */}
      {isAdding && (
        <form 
          onSubmit={handleRegisterIncident}
          className="p-3.5 bg-slate-50 dark:bg-slate-950/80 border border-teal-300/80 dark:border-teal-800/80 rounded-xl space-y-3 animate-in fade-in duration-150 shadow-xs"
        >
          <div>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
              1. Which Life Phase did the incident or problem occur?
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {LIFE_PHASES.map((phase) => {
                const isSelected = formPhase === phase.id;
                return (
                  <button
                    key={phase.id}
                    type="button"
                    onClick={() => handleSelectPhase(phase)}
                    className={`px-2 py-1.5 rounded-lg text-xs font-semibold text-left flex items-center gap-1.5 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-teal-800 dark:bg-teal-700 text-white border-teal-900 dark:border-teal-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span>{phase.icon}</span>
                    <span className="truncate text-[11px]">{phase.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 italic">
              Tip: {LIFE_PHASES.find(p => p.id === formPhase)?.hint}
            </p>
          </div>

          <div className="grid grid-cols-12 gap-2 text-xs items-center">
            <div className="col-span-6 sm:col-span-3">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block mb-0.5">
                Age at Incident
              </label>
              <input
                type="number"
                min="0"
                max="120"
                value={formAge}
                onChange={e => handleAgeChange(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 font-mono font-bold text-xs outline-hidden"
                required
              />
            </div>

            <div className="col-span-6 sm:col-span-3">
              <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block mb-0.5">
                Calendar Year
              </label>
              <input
                type="number"
                min="1920"
                max={currentYear + 1}
                value={formYear}
                onChange={e => handleYearChange(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 font-mono font-bold text-xs outline-hidden"
                required
              />
            </div>

            <div className="col-span-12 sm:col-span-6 text-[11px] text-slate-500 dark:text-slate-400 pt-3">
              <span>Patient is currently <strong>{patientAge} years old</strong>. Timeline connects chronologically.</span>
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block mb-0.5">
              Incident, Trauma, Illness, or Problem Faced:
            </label>
            <textarea
              rows={2}
              value={formIncident}
              onChange={e => setFormIncident(e.target.value)}
              className="w-full p-2.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 text-xs focus:ring-1 focus:ring-teal-500 outline-hidden"
              required
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="px-3 py-1.5 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Register on Timeline</span>
            </button>
          </div>
        </form>
      )}

      {/* Toolbar: Filter Tabs & View Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100 dark:border-slate-800/80">
        {/* Left: Filter Tabs */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
              filter === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            All Events ({unifiedStream.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('incidents')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
              filter === 'incidents'
                ? 'bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-300 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Life Incidents ({unifiedStream.filter(i => i.type === 'life_incident').length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('visits')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
              filter === 'visits'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            OPD Visits ({patientVisits.length})
          </button>
        </div>

        {/* Right: View Switcher, Scroll Controls, Patient Age */}
        <div className="flex items-center gap-2">
          {/* View Mode Switcher */}
          <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('scale')}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                viewMode === 'scale'
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
              title="Horizontal Scale & Alternating Dot Timeline"
            >
              <GitCommit className="w-3.5 h-3.5" />
              <span>Scale Timeline</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
              title="Compact Vertical List View"
            >
              <List className="w-3.5 h-3.5" />
              <span>List View</span>
            </button>
          </div>

          {/* Horizontal Scroll Navigation Arrows (when in scale mode) */}
          {viewMode === 'scale' && filteredItems.length > 2 && (
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => handleScroll('left')}
                className="p-1 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer"
                title="Scroll Timeline Left"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleScroll('right')}
                className="p-1 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer"
                title="Scroll Timeline Right"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/80 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700">
            Age: {patientAge}y
          </span>
        </div>
      </div>

      {/* Main Content Area */}
      {filteredItems.length === 0 ? (
        <div className="p-8 text-center text-slate-400 dark:text-slate-500 text-xs space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl my-4">
          <Sparkles className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600" />
          <p className="font-semibold text-slate-600 dark:text-slate-300">No events registered for this filter.</p>
          <p className="text-[11px] max-w-sm mx-auto">
            Click <strong>"Manual Entry"</strong> above to record a life event or <strong>"Auto-Analyze Case"</strong> to extract turning points from case notes.
          </p>
        </div>
      ) : viewMode === 'scale' ? (
        /* 1. Modern Horizontal Scale & Alternating Dot Timeline */
        <div 
          ref={timelineScrollRef}
          className="relative overflow-x-auto pb-4 pt-2 px-6 select-none scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700 rounded-xl border border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-950/40"
        >
          <div 
            className="relative flex items-stretch py-2"
            style={{ minWidth: `${Math.max(filteredItems.length * 270, 680)}px` }}
          >
            {/* Continuous Central Horizontal Axis Line (Scale Ruler) */}
            <div className="absolute left-4 right-4 top-[205px] -translate-y-1/2 flex items-center pointer-events-none z-0">
              {/* Origin Start Cap */}
              <div className="flex items-center gap-1.5 shrink-0 pr-3">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Birth
                </span>
              </div>

              {/* Central Axis Line */}
              <div className="flex-1 h-1 bg-gradient-to-r from-purple-400 via-teal-500 to-emerald-500 dark:from-purple-500 dark:via-teal-500 dark:to-emerald-400 rounded-full shadow-2xs" />

              {/* Today End Cap */}
              <div className="flex items-center gap-1.5 shrink-0 pl-3">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Today
                </span>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse ring-2 ring-emerald-300 dark:ring-emerald-800" />
              </div>
            </div>

            {/* Alternating Top/Bottom Milestone Columns */}
            {filteredItems.map((item, idx) => {
              const isEven = idx % 2 === 0;
              return (
                <div 
                  key={item.id} 
                  className="w-[270px] shrink-0 flex flex-col items-center px-2 group relative z-10"
                >
                  {/* Top Lane (185px) */}
                  <div className="h-[185px] w-full flex flex-col justify-end items-center pb-2">
                    {isEven ? (
                      <>
                        <div className="w-full">
                          {renderMilestoneCard(item)}
                        </div>
                        {/* Stem down to dot */}
                        <div className={`w-0.5 h-4 shrink-0 ${item.stemColor} group-hover:scale-y-125 transition-transform origin-top`} />
                      </>
                    ) : (
                      /* Top Ghost Age Pill for Odd items */
                      <div className="flex flex-col items-center justify-end h-full pb-2 opacity-50 group-hover:opacity-90 transition-opacity">
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 shadow-2xs">
                          Age {item.age} • {item.year}
                        </span>
                        <div className="w-0.5 h-3 border-l border-dashed border-slate-300 dark:border-slate-700 mt-1" />
                      </div>
                    )}
                  </div>

                  {/* Central Axis Node (40px) */}
                  <div className="h-10 w-full relative flex items-center justify-center">
                    {/* Concentric Ripple Dot on Axis */}
                    <div 
                      className="relative flex items-center justify-center cursor-pointer"
                      title={`${item.title} (Age ${item.age}, ${item.year})`}
                    >
                      {/* Pulsing Emerald Halo for Current Visit */}
                      {item.isCurrentVisit && (
                        <span className="absolute w-8 h-8 rounded-full bg-teal-400/40 animate-ping pointer-events-none" />
                      )}
                      
                      {/* Concentric Outer Ring */}
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center transition-all duration-200 group-hover:scale-125 z-10 bg-white dark:bg-slate-900 border-2 ${item.dotBorderColor} ${
                        item.isCurrentVisit 
                          ? 'ring-4 ring-teal-400/40 border-teal-500 shadow-md shadow-teal-500/20' 
                          : 'group-hover:ring-4 ' + item.dotHaloColor
                      }`}>
                        {/* Inner Solid Circle */}
                        <div className={`w-3 h-3 rounded-full ${item.dotSolidColor} transition-transform group-hover:scale-110`} />
                      </div>
                    </div>
                  </div>

                  {/* Bottom Lane (185px) */}
                  <div className="h-[185px] w-full flex flex-col justify-start items-center pt-2">
                    {!isEven ? (
                      <>
                        {/* Stem down to card */}
                        <div className={`w-0.5 h-4 shrink-0 ${item.stemColor} group-hover:scale-y-125 transition-transform origin-bottom`} />
                        <div className="w-full">
                          {renderMilestoneCard(item)}
                        </div>
                      </>
                    ) : (
                      /* Bottom Ghost Age Pill for Even items */
                      <div className="flex flex-col items-center justify-start h-full pt-2 opacity-50 group-hover:opacity-90 transition-opacity">
                        <div className="w-0.5 h-3 border-l border-dashed border-slate-300 dark:border-slate-700 mb-1" />
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 shadow-2xs">
                          Age {item.age} • {item.year}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* 2. Compact Vertical List View */
        <div className="flex-1 overflow-y-auto min-h-[300px] max-h-[460px] pr-1 relative">
          <div className="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
            {filteredItems.map((item) => (
              <div key={item.id} className="relative group">
                {/* Node Dot on Vertical Spine */}
                <div
                  className={`absolute -left-[1.85rem] top-3.5 w-4 h-4 rounded-full flex items-center justify-center transition-transform group-hover:scale-125 bg-white dark:bg-slate-900 border-2 ${item.dotBorderColor} ${
                    item.isCurrentVisit ? 'ring-4 ring-teal-400/40 border-teal-500' : ''
                  }`}
                >
                  <div className={`w-2 h-2 rounded-full ${item.dotSolidColor}`} />
                </div>

                {renderMilestoneCard(item, true)}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
