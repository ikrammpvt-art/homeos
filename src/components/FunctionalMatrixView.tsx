import React, { useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { 
  Activity, 
  Sparkles, 
  Heart, 
  Shield, 
  Wind, 
  Flame, 
  Zap, 
  RotateCcw, 
  Plus, 
  Trash2,
  Clock,
  CheckCircle,
  FileSpreadsheet
} from 'lucide-react';

export const FunctionalMatrixView: React.FC = () => {
  const { currentVisit, updateCurrentVisitMatrix, selectedPatient } = useClinic();
  const [activeSubTab, setActiveSubTab] = useState<'matrix' | 'timeline'>('matrix');

  if (!currentVisit) {
    return (
      <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 m-6">
        <p className="text-slate-500 dark:text-slate-400">Please select an OPD visit or patient first.</p>
      </div>
    );
  }

  const matrix = currentVisit.functionalMatrix;

  const updateField = (field: keyof typeof matrix, value: any) => {
    updateCurrentVisitMatrix({ [field]: value });
  };

  const addTimelineEvent = () => {
    const newEvent = {
      id: `tl-${Date.now()}`,
      age: '25',
      year: '2026',
      stage: 'Trigger' as const,
      history: 'New clinical event or milestone...',
    };
    updateField('timeline', [...(matrix.timeline || []), newEvent]);
  };

  const updateTimelineEvent = (id: string, updates: any) => {
    const updated = (matrix.timeline || []).map(t => (t.id === id ? { ...t, ...updates } : t));
    updateField('timeline', updated);
  };

  const deleteTimelineEvent = (id: string) => {
    const updated = (matrix.timeline || []).map(t => t).filter(t => t.id !== id);
    updateField('timeline', updated);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Header Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
                FMCN Functional Medicine Matrix & Lifeline
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Organizing Clinical Imbalances & Root Causes for: <span className="font-bold text-slate-800 dark:text-slate-200">{selectedPatient ? `${selectedPatient.title} ${selectedPatient.firstName} ${selectedPatient.surname}` : 'Patient'}</span> (PRN: {currentVisit.prn})
              </p>
            </div>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
          <button
            onClick={() => setActiveSubTab('matrix')}
            className={`px-4 py-2 rounded-lg transition-all cursor-pointer ${
              activeSubTab === 'matrix' ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Clinical Matrix (7 Nodes)
          </button>
          <button
            onClick={() => setActiveSubTab('timeline')}
            className={`px-4 py-2 rounded-lg transition-all cursor-pointer ${
              activeSubTab === 'timeline' ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Functional Lifeline (Timeline)
          </button>
        </div>
      </div>

      {activeSubTab === 'matrix' ? (
        /* Matrix View - Matching Matrix.pdf */
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Retelling Patient's Story (Antecedents, Triggers, Mediators) */}
            <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-sky-200 dark:border-sky-900/60 p-5 shadow-sm space-y-4">
              <div className="bg-sky-50 dark:bg-sky-950/40 px-3 py-2 rounded-lg border border-sky-200 dark:border-sky-900 text-sky-900 dark:text-sky-300 font-extrabold text-xs uppercase tracking-wider">
                Retelling the Patient's Story
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Family History / Antecedents
                </label>
                <textarea
                  rows={4}
                  placeholder="Genetic predisposition, family health history, congenital factors..."
                  value={matrix.familyHistory || ''}
                  onChange={e => updateField('familyHistory', e.target.value)}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Triggering Events (Causations)
                </label>
                <textarea
                  rows={4}
                  placeholder="Infections, severe stress, traumas, accidents, environmental exposures..."
                  value={matrix.triggeringEvents || ''}
                  onChange={e => updateField('triggeringEvents', e.target.value)}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Mediators / Perpetuating Factors
                </label>
                <textarea
                  rows={4}
                  placeholder="Ongoing inflammation, beliefs, psychosocial stressors, diet habits..."
                  value={matrix.mediators || ''}
                  onChange={e => updateField('mediators', e.target.value)}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>

            {/* Right / Center: Physiology & Function (7 Imbalance Nodes + Core) */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-teal-200 dark:border-teal-900/60 p-6 shadow-sm space-y-6">
              <div className="text-center border-b border-teal-100 dark:border-teal-900/40 pb-3">
                <span className="text-xs font-extrabold uppercase tracking-widest text-teal-800 dark:text-teal-400">
                  Physiology and Function: Organizing the Patient's Clinical Imbalances
                </span>
              </div>

              {/* Node Layout matching Matrix.pdf */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. Assimilation */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-800 dark:text-teal-400">Assimilation</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Gut & Respiratory</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Digestion, absorption, microbiome, respiration..."
                    value={matrix.assimilation || ''}
                    onChange={e => updateField('assimilation', e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>

                {/* 2. Defense & Repair */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-800 dark:text-teal-400">Defense & Repair</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Immune System</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Immune function, inflammation, allergies, infection..."
                    value={matrix.defenseRepair || ''}
                    onChange={e => updateField('defenseRepair', e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>

                {/* 3. Structural Integrity */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-800 dark:text-teal-400">Structural Integrity</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Musculoskeletal & Membranes</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Muscles, bones, joints, cellular membrane stability..."
                    value={matrix.structuralIntegrity || ''}
                    onChange={e => updateField('structuralIntegrity', e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>

                {/* 4. Energy */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-800 dark:text-teal-400">Energy</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Mitochondria & ATP</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Fatigue, mitochondrial energy production, oxygenation..."
                    value={matrix.energyMitochondria || ''}
                    onChange={e => updateField('energyMitochondria', e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>

                {/* Central Hub: Mental / Emotional / Spiritual */}
                <div className="md:col-span-2 p-4 bg-teal-50/70 dark:bg-teal-950/40 rounded-2xl border-2 border-teal-300 dark:border-teal-800 text-center space-y-2">
                  <div className="flex items-center justify-center gap-2">
                    <Sparkles className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span className="text-xs font-black uppercase text-teal-900 dark:text-teal-300 tracking-wider">
                      Core: Mental • Emotional • Spiritual
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Core belief systems, psychological wellbeing, emotional holding, spiritual purpose..."
                    value={matrix.mentalEmotionalSpiritual || ''}
                    onChange={e => updateField('mentalEmotionalSpiritual', e.target.value)}
                    className="w-full p-2.5 bg-white dark:bg-slate-900 text-xs rounded-lg border border-teal-200 dark:border-teal-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-center"
                  />
                </div>

                {/* 5. Communication */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-800 dark:text-teal-400">Communication</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Hormones & Neurotransmitters</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Thyroid, adrenal, reproductive hormones, neurotransmitters..."
                    value={matrix.communicationHormone || ''}
                    onChange={e => updateField('communicationHormone', e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>

                {/* 6. Biotransformation & Detoxification */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-800 dark:text-teal-400">Biotransformation</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Detoxification & Liver</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Liver phase I/II clearance, toxic burden, elimination..."
                    value={matrix.biotransformationDetox || ''}
                    onChange={e => updateField('biotransformationDetox', e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>

                {/* 7. Transport */}
                <div className="md:col-span-2 p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-800 dark:text-teal-400">Transport</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">Cardiovascular & Lymphatic Flow</span>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Circulation, blood pressure, lymphatic drainage, vascular tone..."
                    value={matrix.transportCvs || ''}
                    onChange={e => updateField('transportCvs', e.target.value)}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Banner: Modifiable Personal Lifestyle Factors */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-teal-800 dark:text-teal-400 block border-b border-slate-200 dark:border-slate-800 pb-2">
              Modifiable Personal Lifestyle Factors
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Sleep</label>
                <input
                  type="text"
                  placeholder="Hours, quality..."
                  value={matrix.sleep || ''}
                  onChange={e => updateField('sleep', e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Exercise</label>
                <input
                  type="text"
                  placeholder="Movement, routine..."
                  value={matrix.exercise || ''}
                  onChange={e => updateField('exercise', e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Diet</label>
                <input
                  type="text"
                  placeholder="Nutrition, habits..."
                  value={matrix.diet || ''}
                  onChange={e => updateField('diet', e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Stress</label>
                <input
                  type="text"
                  placeholder="Work/personal level..."
                  value={matrix.stress || ''}
                  onChange={e => updateField('stress', e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Relationships</label>
                <input
                  type="text"
                  placeholder="Social support..."
                  value={matrix.relationships || ''}
                  onChange={e => updateField('relationships', e.target.value)}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Timeline View - Matching Timeline.pdf */
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">
                Patient Chronological Health Lifeline
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preconception, Prenatal, Birth, Milestones to Current Concerns
              </p>
            </div>
            <button
              onClick={addTimelineEvent}
              className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Event / Milestone</span>
            </button>
          </div>

          {/* Lifeline Flow Visualization Arrow */}
          <div className="relative py-4">
            <div className="flex items-center justify-between gap-2 overflow-x-auto pb-4">
              {['Preconception', 'Prenatal', 'Birth', 'Milestones', 'Triggers', 'Current Concerns'].map(
                (step, idx) => (
                  <div
                    key={step}
                    className="flex-1 min-w-[130px] p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 text-center relative"
                  >
                    <span className="text-[10px] font-bold text-teal-600 dark:text-teal-400 uppercase block">Phase {idx + 1}</span>
                    <span className="text-xs font-extrabold text-teal-900 dark:text-teal-300">{step}</span>
                  </div>
                )
              )}
            </div>
          </div>

          {/* Timeline Events List */}
          <div className="space-y-3">
            {(matrix.timeline || []).map((node, index) => (
              <div
                key={node.id}
                className="p-4 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
              >
                <div className="md:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500">Stage</label>
                  <select
                    value={node.stage}
                    onChange={e => updateTimelineEvent(node.id, { stage: e.target.value })}
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                  >
                    <option>Preconception</option>
                    <option>Prenatal</option>
                    <option>Birth</option>
                    <option>Milestone</option>
                    <option>Trigger</option>
                    <option>Current</option>
                  </select>
                </div>

                <div className="md:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500">Age</label>
                  <input
                    type="text"
                    value={node.age}
                    onChange={e => updateTimelineEvent(node.id, { age: e.target.value })}
                    placeholder="Age"
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500">Year</label>
                  <input
                    type="text"
                    value={node.year}
                    onChange={e => updateTimelineEvent(node.id, { year: e.target.value })}
                    placeholder="Year"
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>

                <div className="md:col-span-6">
                  <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500">Clinical Event / History</label>
                  <input
                    type="text"
                    value={node.history}
                    onChange={e => updateTimelineEvent(node.id, { history: e.target.value })}
                    placeholder="Describe infection, vaccination reaction, emotional shock, diagnosis..."
                    className="w-full p-2 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
                  />
                </div>

                <div className="md:col-span-1 text-right">
                  <button
                    onClick={() => deleteTimelineEvent(node.id)}
                    className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors cursor-pointer"
                    title="Delete event"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
