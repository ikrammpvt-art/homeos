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
  Activity
} from 'lucide-react';

export const OpdDesk: React.FC = () => {
  const { 
    visits, 
    patients, 
    currentVisit, 
    updateCurrentVisitVitals, 
    updateCurrentVisit,
    createOpdVisit, 
    setCurrentVisitId, 
    setSelectedPatientId,
    setActiveTab, 
  } = useClinic();
  const { isDoctor, isReceptionist } = useAuth();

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
        if (activeVisit) {
          updateCurrentVisit({ status: 'Waiting' });
        }
        const patName = activePatient 
          ? `${activePatient.title} ${activePatient.firstName} ${activePatient.surname}` 
          : 'Patient';
        setDispatchToast(`Token #${activeVisit?.opdNo || '1'} (${patName}) sent to Doctor queue.`);
        setTimeout(() => setDispatchToast(null), 4000);
      }
    }
  };

  const getBmiCategory = (bmiVal: number | '') => {
    if (!bmiVal) return { label: 'Normal', color: 'bg-slate-100 text-slate-700' };
    if (bmiVal < 18.5) return { label: 'Underweight', color: 'bg-amber-50 text-amber-800 border-amber-200' };
    if (bmiVal <= 24.9) return { label: 'Normal (Ideal)', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
    if (bmiVal <= 29.9) return { label: 'Overweight', color: 'bg-amber-50 text-amber-800 border-amber-200' };
    return { label: 'High', color: 'bg-rose-50 text-rose-800 border-rose-200' };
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
        <div className="bg-teal-900 text-white px-4 py-2.5 rounded-lg shadow-sm flex items-center justify-between text-xs font-medium">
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
        <div className="bg-emerald-800 text-white px-4 py-2 rounded-lg shadow-sm flex items-center gap-2 text-xs font-medium">
          <Check className="w-4 h-4" />
          <span>Vitals record saved successfully.</span>
        </div>
      )}

      {/* Main OPD Intake Form */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
        {/* Header */}
        <div className="bg-slate-50 px-6 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Stethoscope className="w-4 h-4 text-teal-800" />
            <h2 className="font-bold text-sm text-slate-900">
              OPD Patient Triage & Vitals
            </h2>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono text-slate-500">
            <span>Date: <strong className="text-slate-800">{activeVisit?.date || 'Today'}</strong></span>
            <span>Time: <strong className="text-slate-800">{activeVisit?.time || '--:--'}</strong></span>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Patient Quick Selector & OPD Token */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center bg-slate-50 p-3.5 rounded-lg border border-slate-200">
            <div className="md:col-span-7 relative">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Select / Search Patient
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search registered patients by name, phone or PRN..."
                  value={patientSearch}
                  onChange={e => setPatientSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-white text-xs rounded-md border border-slate-300 focus:border-teal-700 outline-hidden font-medium"
                />
              </div>

              {patientSearch.trim() && filteredPatients.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-30 max-h-52 overflow-y-auto">
                  {filteredPatients.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        createOpdVisit(p.id);
                        setPatientSearch('');
                      }}
                      className="w-full p-2.5 text-left text-xs hover:bg-slate-50 border-b border-slate-100 flex justify-between cursor-pointer"
                    >
                      <span className="font-semibold text-slate-900">
                        {p.title} {p.firstName} {p.surname}
                      </span>
                      <span className="font-mono text-teal-800 text-[11px]">{p.prn}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="md:col-span-5 flex items-center gap-3">
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Token No.</label>
                <div className="py-1.5 px-3 bg-white border border-slate-300 font-mono font-bold text-xs text-teal-900 rounded-md">
                  {activeVisit?.opdNo || 'OPD-1'}
                </div>
              </div>
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Status</label>
                <div className="py-1.5 px-3 bg-white border border-slate-300 text-xs font-semibold text-slate-800 rounded-md">
                  {activeVisit?.status || 'Waiting'}
                </div>
              </div>
            </div>
          </div>

          {/* Active Patient Dossier */}
          <div className="bg-slate-50/60 p-4 rounded-lg border border-slate-200 grid grid-cols-2 md:grid-cols-12 gap-3 text-xs">
            <div className="col-span-2 md:col-span-3">
              <div className="text-[11px] text-slate-500 font-medium">PRN Number</div>
              <div className="font-mono font-bold text-teal-900 mt-0.5">{activePatient?.prn || '---'}</div>
            </div>

            <div className="col-span-2 md:col-span-5">
              <div className="text-[11px] text-slate-500 font-medium">Patient Full Name</div>
              <div className="font-semibold text-slate-900 mt-0.5 truncate">
                {activePatient ? `${activePatient.title} ${activePatient.firstName} ${activePatient.middleName || ''} ${activePatient.surname}`.trim() : 'Patient Record'}
              </div>
            </div>

            <div className="col-span-1 md:col-span-2">
              <div className="text-[11px] text-slate-500 font-medium">Age & Gender</div>
              <div className="font-semibold text-slate-800 mt-0.5">
                {activePatient?.age ? `${activePatient.age}y / ${activePatient.gender?.charAt(0) || 'M'}` : '—'}
              </div>
            </div>

            <div className="col-span-1 md:col-span-2">
              <div className="text-[11px] text-slate-500 font-medium">Contact</div>
              <div className="font-mono text-slate-700 mt-0.5">{activePatient?.phone || '—'}</div>
            </div>
          </div>

          {/* Vitals Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-600" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Patient Vitals & Baseline Measurements
                </span>
              </div>
              <span className="text-[11px] text-slate-400">Standard clinical examination</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {/* Height */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Height (cm)</label>
                <input
                  type="number"
                  placeholder="e.g. 172"
                  value={vitals.heightCm || ''}
                  onChange={e => handleHeightChange(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono"
                />
              </div>

              {/* Weight */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Weight (kg)</label>
                <input
                  type="number"
                  placeholder="e.g. 68"
                  value={vitals.weightKg || ''}
                  onChange={e => handleWeightChange(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono"
                />
              </div>

              {/* BMI */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Body Mass Index (BMI)</label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 py-1.5 px-3 bg-slate-50 border border-slate-300 rounded-md font-mono font-bold text-slate-800">
                    {vitals.bmi || '—'}
                  </div>
                  {vitals.bmi && (
                    <span className={`px-2 py-1 rounded text-[10px] font-semibold border ${getBmiCategory(vitals.bmi).color}`}>
                      {getBmiCategory(vitals.bmi).label}
                    </span>
                  )}
                </div>
              </div>

              {/* Pulse */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Pulse Rate (bpm)</label>
                <input
                  type="number"
                  placeholder="e.g. 72"
                  value={vitals.pulseBpm || ''}
                  onChange={e => updateCurrentVisitVitals({ pulseBpm: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono"
                />
              </div>

              {/* Blood Pressure (Sys/Dia) */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">BP Systolic / Diastolic</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    placeholder="120"
                    value={vitals.bpSys || ''}
                    onChange={e => updateCurrentVisitVitals({ bpSys: e.target.value ? Number(e.target.value) : '' })}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono text-center"
                  />
                  <span className="text-slate-400">/</span>
                  <input
                    type="number"
                    placeholder="80"
                    value={vitals.bpDia || ''}
                    onChange={e => updateCurrentVisitVitals({ bpDia: e.target.value ? Number(e.target.value) : '' })}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono text-center"
                  />
                  <span className="text-[10px] text-slate-400 font-mono">mmHg</span>
                </div>
              </div>

              {/* Respiratory Rate */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Respiratory Rate (rr/min)</label>
                <input
                  type="number"
                  placeholder="e.g. 18"
                  value={vitals.rrBpm || ''}
                  onChange={e => updateCurrentVisitVitals({ rrBpm: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono"
                />
              </div>

              {/* SpO2 */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">SpO2 Level (%)</label>
                <input
                  type="number"
                  placeholder="e.g. 98"
                  value={vitals.spo2Pct || ''}
                  onChange={e => updateCurrentVisitVitals({ spo2Pct: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono"
                />
              </div>

              {/* Random Blood Sugar */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Random Blood Sugar (mg/dL)</label>
                <input
                  type="number"
                  placeholder="e.g. 110"
                  value={vitals.bslR || ''}
                  onChange={e => updateCurrentVisitVitals({ bslR: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md focus:border-teal-700 outline-hidden font-mono"
                />
              </div>
            </div>
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
            <div className="text-xs text-slate-500">
              {isReceptionist ? 'Reception Desk: Intake details will be queued for the attending doctor.' : 'Doctor Desk: Record vitals or proceed to clinical consultation.'}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveOpd(false)}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md text-xs font-semibold transition-colors cursor-pointer"
              >
                Save Vitals
              </button>

              {isReceptionist ? (
                <button
                  type="button"
                  onClick={() => handleSaveOpd(true)}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send to Doctor Queue</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSaveOpd(true)}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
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
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="bg-slate-50 px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-600" />
            <h3 className="font-bold text-slate-900 text-xs">Today's Patient Queue ({visits.length})</h3>
          </div>
          <span className="text-[11px] text-slate-500">Active OPD Tracking</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/50 text-slate-600 font-bold border-b border-slate-200 text-[10px] uppercase tracking-wider">
                <th className="py-2.5 px-3">Token</th>
                <th className="py-2.5 px-3">PRN</th>
                <th className="py-2.5 px-3">Patient Name</th>
                <th className="py-2.5 px-3">Time</th>
                <th className="py-2.5 px-3">Vitals</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visits.map(v => {
                const pat = patients.find(p => p.id === v.patientId);
                const isSelected = v.id === activeVisit?.id;

                return (
                  <tr
                    key={v.id}
                    className={`hover:bg-slate-50 transition-colors ${isSelected ? 'bg-slate-50/80 font-medium' : ''}`}
                  >
                    <td className="py-2.5 px-3 font-mono font-bold text-teal-800">{v.opdNo}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 text-[11px]">{v.prn}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {pat ? `${pat.title} ${pat.firstName} ${pat.surname}` : 'Patient'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">{v.time}</td>
                    <td className="py-2.5 px-3 text-slate-600 font-mono text-[11px]">
                      {v.vitals.bpSys ? `BP ${v.vitals.bpSys}/${v.vitals.bpDia}` : 'BP --'} • {v.vitals.pulseBpm ? `${v.vitals.pulseBpm} bpm` : 'P --'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          v.status === 'Completed'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : v.status === 'In Consultation'
                            ? 'bg-teal-50 text-teal-800 border-teal-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {v.status}
                      </span>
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
                          className="px-2.5 py-1 bg-teal-800 hover:bg-teal-900 text-white rounded text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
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
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-medium cursor-pointer"
                        >
                          Select
                        </button>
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
