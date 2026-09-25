import React, { useState, useMemo } from 'react';
import { useClinic } from '../context/ClinicContext';
import { TimelineNode, OpdVisit } from '../types';
import { 
  History, 
  TrendingUp, 
  Plus, 
  Trash2, 
  Maximize2, 
  Calendar, 
  AlertCircle, 
  CheckCircle2, 
  Pill, 
  Sparkles, 
  Clock, 
  Activity,
  Layers,
  X,
  ChevronRight,
  Filter,
  Headphones
} from 'lucide-react';
import { VoiceRecordingTimespanPlayer } from './VoiceRecordingTimespanPlayer';

interface UnifiedTimelineItem {
  id: string;
  type: 'milestone' | 'visit';
  dateLabel: string;
  age: string;
  year: string;
  title: string;
  category: 'Trigger' | 'Illness' | 'Milestone' | 'Initial Visit' | 'Follow-up' | 'Current';
  description: string;
  remedy?: string;
  outcome?: string;
  vitals?: string;
  severityLevel: number; // 1 (Well) to 5 (Severe distress)
  isCurrent?: boolean;
}

export const PatientTimelineTrajectory: React.FC = () => {
  const { currentVisit, selectedPatient, visits, updateCurrentVisitMatrix, setCurrentVisitId } = useClinic();
  
  // UI states
  const [activeView, setActiveView] = useState<'timeline' | 'graph'>('timeline');
  const [filter, setFilter] = useState<'all' | 'triggers' | 'followups'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAudioTimespanOpen, setIsAudioTimespanOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<UnifiedTimelineItem | null>(null);

  // Form states for adding custom milestone
  const [isAdding, setIsAdding] = useState(false);
  const [formAge, setFormAge] = useState(selectedPatient?.age ? String(selectedPatient.age) : '25');
  const [formYear, setFormYear] = useState(new Date().getFullYear().toString());
  const [formStage, setFormStage] = useState<'Trigger' | 'Milestone' | 'Birth' | 'Current'>('Trigger');
  const [formHistory, setFormHistory] = useState('');

  // 1. Gather all visits for the selected patient
  const patientVisits = useMemo(() => {
    if (!selectedPatient) return [];
    return visits
      .filter(v => v.patientId === selectedPatient.id)
      .sort((a, b) => (a.visitNo || 0) - (b.visitNo || 0));
  }, [visits, selectedPatient]);

  // 2. Build unified chronological stream of life milestones + follow-up visits
  const unifiedItems: UnifiedTimelineItem[] = useMemo(() => {
    const items: UnifiedTimelineItem[] = [];

    // A. Life milestones from currentVisit.functionalMatrix.timeline
    const rawTimeline = currentVisit?.functionalMatrix?.timeline || [];
    rawTimeline.forEach(tl => {
      let cat: UnifiedTimelineItem['category'] = 'Milestone';
      let sev = 2;

      if (tl.stage === 'Trigger') {
        cat = 'Trigger';
        sev = 4;
      } else if (tl.stage === 'Birth' || tl.stage === 'Milestone') {
        cat = 'Milestone';
        sev = 1;
      } else if (tl.stage === 'Current') {
        cat = 'Current';
        sev = 3;
      }

      // Detect severity from text keywords
      const lower = tl.history.toLowerCase();
      if (lower.includes('severe') || lower.includes('stress') || lower.includes('death') || lower.includes('grief') || lower.includes('infection') || lower.includes('measles')) {
        sev = 4;
      }

      items.push({
        id: tl.id,
        type: 'milestone',
        dateLabel: `${tl.year} (Age ${tl.age}Y)`,
        age: tl.age,
        year: tl.year,
        title: `${tl.stage === 'Trigger' ? '⚡ Causation / Trigger' : tl.stage} • Age ${tl.age}`,
        category: cat,
        description: tl.history,
        severityLevel: sev,
        isCurrent: tl.stage === 'Current',
      });
    });

    // B. Clinical Visits (Initial & Follow-ups)
    patientVisits.forEach((v) => {
      const isCur = v.id === currentVisit?.id;
      const isInitial = v.visitNo === 1;
      const isFollowUp = v.visitNo > 1;

      const remediesSummary = v.prescriptions && v.prescriptions.length > 0
        ? v.prescriptions.map(p => `${p.medicineName} ${p.potency}`).join(', ')
        : undefined;

      const visitYear = v.date ? v.date.split('-')[0] : '2026';
      const approxAge = selectedPatient?.age ? String(selectedPatient.age) : '25';

      items.push({
        id: v.id,
        type: 'visit',
        dateLabel: v.date,
        age: approxAge,
        year: visitYear,
        title: isInitial ? `OPD Visit #1 (Initial Case)` : `OPD Visit #${v.visitNo} (Follow-up)`,
        category: isInitial ? 'Initial Visit' : 'Follow-up',
        description: v.caseHistory?.chiefComplaints || 'Consultation assessment',
        remedy: remediesSummary,
        outcome: v.caseHistory?.remediesAndReviewCase || (isInitial ? 'Baseline Totality Recorded' : 'Follow-up Assessment'),
        vitals: v.vitals ? `BP ${v.vitals.bpSys}/${v.vitals.bpDia} • Wt ${v.vitals.weightKg}kg • BSL ${v.vitals.bslR}` : undefined,
        severityLevel: isInitial ? 5 : Math.max(2, 5 - (v.visitNo * 1)), // decreases with successful follow-ups
        isCurrent: isCur,
      });
    });

    // Sort chronologically: milestones with lower years first, visits in their actual years
    return items.sort((a, b) => {
      const yearDiff = parseInt(a.year || '0', 10) - parseInt(b.year || '0', 10);
      if (yearDiff !== 0) return yearDiff;
      const ageDiff = parseInt(a.age || '0', 10) - parseInt(b.age || '0', 10);
      if (ageDiff !== 0) return ageDiff;
      // Milestones before visits in same year
      if (a.type !== b.type) return a.type === 'milestone' ? -1 : 1;
      return 0;
    });
  }, [currentVisit, patientVisits, selectedPatient]);

  // Filtered items
  const filteredItems = useMemo(() => {
    if (filter === 'triggers') {
      return unifiedItems.filter(i => i.category === 'Trigger' || i.category === 'Milestone');
    }
    if (filter === 'followups') {
      return unifiedItems.filter(i => i.type === 'visit');
    }
    return unifiedItems;
  }, [unifiedItems, filter]);

  // Add new milestone
  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formHistory.trim()) return;

    const newMilestone: TimelineNode = {
      id: `tl-${Date.now()}`,
      age: formAge || '0',
      year: formYear || new Date().getFullYear().toString(),
      stage: formStage,
      history: formHistory.trim(),
    };

    const currentTimeline = currentVisit?.functionalMatrix?.timeline || [];
    const updated = [...currentTimeline, newMilestone];
    updateCurrentVisitMatrix({ timeline: updated });

    setFormHistory('');
    setIsAdding(false);
  };

  // Delete milestone
  const handleDeleteMilestone = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const currentTimeline = currentVisit?.functionalMatrix?.timeline || [];
    const updated = currentTimeline.filter(m => m.id !== id);
    updateCurrentVisitMatrix({ timeline: updated });
  };

  // Helper colors
  const getBadgeStyle = (category: UnifiedTimelineItem['category']) => {
    switch (category) {
      case 'Trigger':
        return 'bg-rose-100 dark:bg-rose-950/40 text-rose-800 dark:text-rose-400 border-rose-200 dark:border-rose-900/60';
      case 'Illness':
        return 'bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border-amber-200 dark:border-amber-900/60';
      case 'Initial Visit':
        return 'bg-blue-100 dark:bg-blue-950/40 text-blue-900 dark:text-blue-400 border-blue-200 dark:border-blue-900/60';
      case 'Follow-up':
        return 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60';
      case 'Current':
        return 'bg-teal-100 dark:bg-teal-950/40 text-teal-900 dark:text-teal-300 border-teal-300 dark:border-teal-700/60 ring-1 ring-teal-400 dark:ring-teal-500';
      default:
        return 'bg-purple-100 dark:bg-purple-950/40 text-purple-800 dark:text-purple-400 border-purple-200 dark:border-purple-900/60';
    }
  };

  const getNodeDotColor = (category: UnifiedTimelineItem['category'], isCur?: boolean) => {
    if (isCur) return 'bg-teal-500 ring-4 ring-teal-200 dark:ring-teal-900 scale-125';
    switch (category) {
      case 'Trigger':
        return 'bg-rose-500 ring-2 ring-rose-200 dark:ring-rose-900';
      case 'Illness':
        return 'bg-amber-500 ring-2 ring-amber-200 dark:ring-amber-900';
      case 'Initial Visit':
        return 'bg-blue-600 ring-2 ring-blue-200 dark:ring-blue-900';
      case 'Follow-up':
        return 'bg-emerald-500 ring-2 ring-emerald-200 dark:ring-emerald-900';
      default:
        return 'bg-purple-500 ring-2 ring-purple-200 dark:ring-purple-900';
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col h-full space-y-3 transition-colors">
      {/* Header with Title and View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/60 flex items-center justify-center text-teal-700 dark:text-teal-400">
            <History className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase text-teal-950 dark:text-teal-200 tracking-wide">
                PATIENT ILLNESS TRAJECTORY & TIMELINE
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                {unifiedItems.length} Events
              </span>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Root Causation / Base Triggers ➔ Follow-up Consultations
            </p>
          </div>
        </div>

        {/* View Switcher & Action Buttons */}
        <div className="flex items-center gap-1.5 text-xs">
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setActiveView('timeline')}
              className={`px-2 py-1 rounded text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                activeView === 'timeline'
                  ? 'bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>Timeline</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView('graph')}
              className={`px-2 py-1 rounded text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                activeView === 'graph'
                  ? 'bg-white dark:bg-slate-900 text-teal-900 dark:text-teal-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              <span>Trajectory Graph</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsAudioTimespanOpen(!isAudioTimespanOpen)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer ${
              isAudioTimespanOpen
                ? 'bg-gradient-to-r from-teal-700 to-emerald-700 text-white shadow-sm'
                : 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 text-slate-950 shadow-sm shadow-amber-500/20'
            }`}
            title="Listen to 18:22 Voice Recording Timespan"
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>{isAudioTimespanOpen ? 'Close Audio' : 'Audio Timespan (18:22)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAdding(!isAdding)}
            className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
            title="Add Milestone / Incident"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>

          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="p-1 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-lg transition-colors cursor-pointer"
            title="Expand Fullscreen View"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Audio Timespan Player Drawer */}
      {isAudioTimespanOpen && (
        <div className="animate-in fade-in duration-200">
          <VoiceRecordingTimespanPlayer />
        </div>
      )}

      {/* Filter Tabs (All / Triggers / Follow-ups) */}
      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
              filter === 'all'
                ? 'bg-teal-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            All Journey ({unifiedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('triggers')}
            className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
              filter === 'triggers'
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/60'
            }`}
          >
            Base Triggers ({unifiedItems.filter(i => i.category === 'Trigger' || i.category === 'Milestone').length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('followups')}
            className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
              filter === 'followups'
                ? 'bg-emerald-600 text-white'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
            }`}
          >
            Follow-ups & Remedies ({patientVisits.length})
          </button>
        </div>

        <span className="text-[10px] text-slate-400 hidden sm:inline">
          {selectedPatient?.firstName} {selectedPatient?.surname}
        </span>
      </div>

      {/* Quick Add Form Dropdown */}
      {isAdding && (
        <form onSubmit={handleAddMilestone} className="p-2.5 bg-teal-50/70 dark:bg-slate-800/80 border border-teal-200 dark:border-slate-700 rounded-xl space-y-2 animate-in fade-in duration-150">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-teal-950 dark:text-teal-200 flex items-center gap-1">
              <Plus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              Add Incident, Trigger, or Life Event
            </span>
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="text-slate-400 hover:text-slate-600 text-xs"
            >
              ✕
            </button>
          </div>
          <div className="grid grid-cols-12 gap-2 text-xs">
            <div className="col-span-3">
              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">Age</label>
              <input
                type="text"
                placeholder="Age (e.g. 19)"
                value={formAge}
                onChange={e => setFormAge(e.target.value)}
                className="w-full p-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 font-mono text-xs"
                required
              />
            </div>
            <div className="col-span-4">
              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">Year</label>
              <input
                type="text"
                placeholder="Year (e.g. 2020)"
                value={formYear}
                onChange={e => setFormYear(e.target.value)}
                className="w-full p-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 font-mono text-xs"
                required
              />
            </div>
            <div className="col-span-5">
              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">Category</label>
              <select
                value={formStage}
                onChange={e => setFormStage(e.target.value as any)}
                className="w-full p-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                <option value="Trigger">⚡ Trigger / Causation</option>
                <option value="Milestone">🟣 Life Milestone / Illness</option>
                <option value="Birth">👶 Birth / Early Childhood</option>
                <option value="Current">⭐ Current Presentation</option>
              </select>
            </div>
            <div className="col-span-12">
              <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-400 block mb-0.5">Clinical Incident / Narrative</label>
              <textarea
                rows={2}
                placeholder="e.g. Severe emotional shock after death of grandfather; began withholding feelings and suppressed grief..."
                value={formHistory}
                onChange={e => setFormHistory(e.target.value)}
                className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 text-xs"
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="px-2.5 py-1 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded font-bold text-xs shadow-xs cursor-pointer"
            >
              Save Event
            </button>
          </div>
        </form>
      )}

      {/* Main Content: Timeline View vs Trajectory Graph */}
      <div className="flex-1 overflow-y-auto max-h-56 pr-1 relative">
        {activeView === 'timeline' ? (
          /* Vertical Connected Stream */
          <div className="relative pl-6 space-y-3.5 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-700">
            {filteredItems.length === 0 ? (
              <div className="p-4 text-center text-slate-400 dark:text-slate-500 text-xs">
                No events recorded for this filter.
              </div>
            ) : (
              filteredItems.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setSelectedItem(item)}
                  className={`relative group p-2.5 rounded-xl border transition-all cursor-pointer ${
                    item.isCurrent
                      ? 'bg-teal-50/50 dark:bg-teal-950/40 border-teal-300 dark:border-teal-700/60 shadow-xs'
                      : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-teal-200 dark:hover:border-teal-700 hover:bg-slate-50/80 dark:hover:bg-slate-800'
                  }`}
                >
                  {/* Node Dot on Connected Line */}
                  <div
                    className={`absolute -left-[1.85rem] top-3.5 w-3 h-3 rounded-full transition-transform ${getNodeDotColor(
                      item.category,
                      item.isCurrent
                    )} group-hover:scale-125`}
                  />

                  {/* Header Row */}
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        {item.dateLabel}
                      </span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold border ${getBadgeStyle(item.category)}`}>
                        {item.category}
                      </span>
                      <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                      {item.type === 'milestone' && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteMilestone(item.id, e)}
                          className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                          title="Delete Milestone"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      {item.type === 'visit' && (
                        <button
                          type="button"
                          onClick={() => setCurrentVisitId(item.id)}
                          className="text-[10px] text-teal-700 dark:text-teal-400 font-bold hover:underline flex items-center cursor-pointer"
                          title="Open Case Paper for this Visit"
                        >
                          Open ➔
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Incident Narrative / Chief Complaint */}
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>

                  {/* Follow-up Remedy / Outcome Pill */}
                  {item.remedy && (
                    <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1 text-emerald-800 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/60 truncate">
                        <Pill className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Rx: {item.remedy}</span>
                      </div>
                      {item.outcome && (
                        <span className="text-slate-500 dark:text-slate-400 truncate max-w-[150px] font-medium italic">
                          {item.outcome}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Vitals snapshot */}
                  {item.vitals && (
                    <div className="mt-1 text-[10px] font-mono text-slate-400 dark:text-slate-500">
                      {item.vitals}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ) : (
          /* Visual Trajectory Graph Mode */
          <div className="p-3 bg-gradient-to-b from-slate-50 to-white rounded-xl border border-slate-200">
            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
              <span className="flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-teal-600" />
                Longitudinal Health & Symptom Distress Curve
              </span>
              <span className="text-[10px] text-slate-400">Click any node for details</span>
            </div>

            {/* SVG Visual Graph Curve */}
            <div className="relative w-full h-36 border-b border-l border-slate-200 pl-4 pb-4">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 500 120" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="gradPath" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#8b5cf6" />
                    <stop offset="35%" stopColor="#f43f5e" />
                    <stop offset="70%" stopColor="#0284c7" />
                    <stop offset="100%" stopColor="#10b981" />
                  </linearGradient>
                </defs>

                {/* Grid guidelines */}
                <line x1="0" y1="20" x2="500" y2="20" stroke="#f1f5f9" strokeDasharray="3 3" />
                <line x1="0" y1="60" x2="500" y2="60" stroke="#f1f5f9" strokeDasharray="3 3" />
                <line x1="0" y1="100" x2="500" y2="100" stroke="#f1f5f9" strokeDasharray="3 3" />

                {/* Connecting Polyline Curve */}
                {unifiedItems.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="url(#gradPath)"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={unifiedItems
                      .map((item, idx) => {
                        const x = (idx / (unifiedItems.length - 1)) * 480 + 10;
                        // Higher severity = lower y (higher peak on chart)
                        const y = 110 - (item.severityLevel * 20);
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                )}

                {/* Node Circles */}
                {unifiedItems.map((item, idx) => {
                  const x = (idx / (Math.max(1, unifiedItems.length - 1))) * 480 + 10;
                  const y = 110 - (item.severityLevel * 20);
                  const isSelected = selectedItem?.id === item.id;
                  const isCurrent = item.isCurrent;

                  return (
                    <g key={item.id} className="cursor-pointer" onClick={() => setSelectedItem(item)}>
                      {isCurrent && (
                        <circle cx={x} cy={y} r="10" fill="#0d9488" opacity="0.25" className="animate-ping" />
                      )}
                      <circle
                        cx={x}
                        cy={y}
                        r={isSelected ? '7' : isCurrent ? '6' : '5'}
                        fill={
                          item.category === 'Trigger' ? '#f43f5e' :
                          item.category === 'Initial Visit' ? '#0284c7' :
                          item.category === 'Follow-up' ? '#10b981' :
                          item.isCurrent ? '#0d9488' : '#8b5cf6'
                        }
                        stroke="#ffffff"
                        strokeWidth="2"
                        className="transition-all hover:scale-150"
                      />
                      {/* Year label below */}
                      <text
                        x={x}
                        y="128"
                        textAnchor="middle"
                        fontSize="9"
                        fill="#64748b"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {item.year}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Selected Node Details Box */}
            {selectedItem ? (
              <div className="mt-3 p-2.5 bg-white rounded-lg border border-teal-200 shadow-xs text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-teal-900">{selectedItem.title}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold border ${getBadgeStyle(selectedItem.category)}`}>
                    {selectedItem.category}
                  </span>
                </div>
                <p className="text-slate-700 text-[11px]">{selectedItem.description}</p>
                {selectedItem.remedy && (
                  <p className="text-[10px] text-emerald-800 font-bold">💊 Prescribed: {selectedItem.remedy}</p>
                )}
                {selectedItem.outcome && (
                  <p className="text-[10px] text-slate-500 italic">Response: {selectedItem.outcome}</p>
                )}
              </div>
            ) : (
              <div className="mt-2 text-center text-[10px] text-slate-400 italic">
                Tip: Click any node to inspect symptoms, triggers, and remedy progression.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expanded Consultation Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 bg-teal-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-teal-800 flex items-center justify-center text-teal-200">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base">Longitudinal Patient Journey & Clinical Trajectory</h3>
                  <p className="text-xs text-teal-200">
                    {selectedPatient?.firstName} {selectedPatient?.surname} (PRN: {selectedPatient?.prn}) • {selectedPatient?.age} Yrs / {selectedPatient?.gender}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-teal-200 hover:text-white hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50/50 dark:bg-slate-950">
              {/* Chronological Table View */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
                <div className="p-3 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 font-extrabold text-xs text-slate-800 dark:text-slate-200 uppercase flex items-center justify-between">
                  <span>Complete Chronological Timeline (Base ➔ Current Follow-up)</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                    {unifiedItems.length} Milestones Recorded
                  </span>
                </div>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700 font-bold text-[11px]">
                      <th className="p-3">Timeline Point</th>
                      <th className="p-3">Category</th>
                      <th className="p-3">Clinical Event / Chief Complaints</th>
                      <th className="p-3">Remedy / Intervention</th>
                      <th className="p-3">Outcome / Response</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {unifiedItems.map((item) => (
                      <tr key={item.id} className={item.isCurrent ? 'bg-teal-50/40 dark:bg-teal-950/30 font-semibold' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}>
                        <td className="p-3 font-mono text-[11px]">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{item.year}</div>
                          <div className="text-slate-500 dark:text-slate-400">Age {item.age} Y</div>
                        </td>
                        <td className="p-3">
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${getBadgeStyle(item.category)}`}>
                            {item.category}
                          </span>
                        </td>
                        <td className="p-3 text-slate-800 dark:text-slate-200 max-w-sm">
                          <div className="font-bold text-xs">{item.title}</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{item.description}</div>
                        </td>
                        <td className="p-3">
                          {item.remedy ? (
                            <span className="font-bold text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 rounded border border-emerald-200 dark:border-emerald-800/60 inline-block text-[11px]">
                              💊 {item.remedy}
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-600 italic">—</span>
                          )}
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-400 text-[11px]">
                          {item.outcome || '—'}
                        </td>
                        <td className="p-3 text-right">
                          {item.type === 'visit' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentVisitId(item.id);
                                setIsModalOpen(false);
                              }}
                              className="px-2.5 py-1 bg-teal-600 text-white rounded text-[11px] font-bold hover:bg-teal-700 cursor-pointer"
                            >
                              Open Visit
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => handleDeleteMilestone(item.id, e)}
                              className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Organon §83–§104: Complete longitudinal totality and dynamic follow-up response tracking.
              </span>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Close View
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
