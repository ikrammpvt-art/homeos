import React, { useEffect, useState } from 'react';
import { useClinic } from '../context/ClinicContext';
import { OpdVisit, PrescriptionItem } from '../types';
import { X, History, Pill, AlertCircle, CheckCircle2, Copy, Activity, FileText } from 'lucide-react';
import { formatFullName } from '../utils/names';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { NOT_RECORDED, earlierVisits, isCompletedVisit, pastVisitVitals, recordedText } from '../utils/visitHistory';
import { menstrualSummary } from '../utils/menstrual';
import { MenstrualSummary } from './MenstrualSummary';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onRepeatRemedy?: (rx: {
    medicineName: string;
    potency: string;
    prescription: string;
    tips: string;
    days: number;
    yesGenericName?: string;
  }) => void;
  /** The patient whose history to show. Defaults to the patient open in the clinic. */
  patientId?: string;
  /** The consultation being written today. It is always left out of its own history. */
  currentVisitId?: string;
  /** A fresh read from the database. When omitted, the clinic's live copy is used. */
  visits?: OpdVisit[];
}

export const PatientPastHistoryModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onRepeatRemedy,
  patientId,
  currentVisitId,
  visits,
}) => {
  const { currentVisit, selectedPatient, visits: clinicVisits, patients } = useClinic();
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [copiedToast, setCopiedToast] = useState<string | null>(null);
  const dialogRef = useDialogFocus<HTMLDivElement>(isOpen && !!selectedPatient, onClose);

  // A new patient or a fresh opening starts on the latest past visit, never on a visit picked earlier.
  useEffect(() => { setSelectedVisitId(null); }, [isOpen, selectedPatient?.id, patientId]);

  if (!isOpen || !selectedPatient) return null;

  // The history is read for one patient, and the open consultation is found by its own id, so a
  // previous visit can never be mistaken for today's and today can never appear as its own history.
  const historyVisits = visits ?? clinicVisits;
  const historyPatientId = patientId || selectedPatient.id;
  // The name and PRN shown must belong to the patient whose visits are listed.
  const historyPatient = patients.find(p => p.id === historyPatientId) || selectedPatient;
  const consultingVisit = currentVisitId
    ? historyVisits.find(v => v.id === currentVisitId) || currentVisit
    : currentVisit;

  // Visits before the open one, newest first (same rule as the case paper's follow-up file).
  const previousVisits = earlierVisits(historyVisits, historyPatientId, consultingVisit);

  // Default selected visit is the latest previous visit
  const activeVisit = selectedVisitId 
    ? previousVisits.find(v => v.id === selectedVisitId) || previousVisits[0]
    : previousVisits[0];

  // Older visits stored the transcript beside the case history; newer ones store it inside it.
  const activeTranscript = activeVisit
    ? recordedText(activeVisit.caseHistory?.audioTranscript || activeVisit.audioTranscript)
    : '';

  const handleCopyRx = (rx: PrescriptionItem) => {
    if (onRepeatRemedy) {
      onRepeatRemedy({
        medicineName: rx.medicineName,
        potency: rx.potency,
        prescription: rx.prescription,
        tips: rx.tips,
        days: rx.days,
        yesGenericName: rx.yesGenericName,
      });
      setCopiedToast(`Copied ${rx.medicineName} ${rx.potency} to prescription builder!`);
      setTimeout(() => setCopiedToast(null), 3000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs select-none animate-modal-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="past-history-title"
        tabIndex={-1}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-modal-dialog"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-800 dark:bg-teal-700 text-white flex items-center justify-center font-bold">
              <History className="w-4 h-4 text-teal-100" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="past-history-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Previous Consultations & Prescriptions History
                </h3>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 font-semibold">
                  {previousVisits.length} {previousVisits.length === 1 ? 'Past Visit' : 'Past Visits'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Patient:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {formatFullName(historyPatient)}
                </strong>{' '}
                • PRN: <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">{historyPatient.prn}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close history"
            className="p-3 sm:p-1.5 text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Copied Toast Banner */}
        {copiedToast && (
          <div className="px-4 py-2 bg-emerald-700 text-white text-xs font-semibold flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{copiedToast}</span>
            </div>
          </div>
        )}

        {/* Modal Body */}
        {previousVisits.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-400 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">No previous consultation history available.</h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Once this visit is saved, it will appear here at the patient's next visit.
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12">
            {/* Left Column: List of Past Visits */}
            <div className="md:col-span-4 border-r border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3 overflow-y-auto space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 px-1 pb-1">
                Select Past Visit
              </div>

              {previousVisits.map((v) => {
                const isSelected = activeVisit?.id === v.id;
                const primaryRx = v.prescriptions?.[0];
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVisitId(v.id)}
                    className={`w-full p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-300 dark:border-teal-700/60 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="flex items-center gap-1.5">
                        <span className="font-bold font-mono text-teal-900 dark:text-teal-300">
                          Visit #{v.visitNo || 1}
                        </span>
                        {!isCompletedVisit(v) && (
                          <span className="text-[11px] font-semibold px-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                            Not completed
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                        {v.date}
                      </span>
                    </div>

                    <div className="text-xs text-slate-700 dark:text-slate-300 font-medium line-clamp-1 mb-1.5">
                      {recordedText(v.caseHistory?.chiefComplaints) || 'No complaints recorded'}
                    </div>

                    <div className="text-[11px] border-t border-slate-100 dark:border-slate-800/80 pt-1.5">
                      <span className="block font-medium text-teal-700 dark:text-teal-400 truncate">
                        Rx: {primaryRx ? `${primaryRx.medicineName} ${primaryRx.potency}` : 'None'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Column: Detailed Clinical Dossier for Selected Visit */}
            {activeVisit && (
              <div key={activeVisit.id} className="md:col-span-8 p-4 sm:p-5 overflow-y-auto space-y-4">
                {/* Visit Banner */}
                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/60">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        Visit #{activeVisit.visitNo} Dossier
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                        isCompletedVisit(activeVisit)
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}>
                        {isCompletedVisit(activeVisit) ? 'Completed' : `Not completed (${activeVisit.status})`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                      Date: {activeVisit.date} • Time: {activeVisit.time} • Token: {activeVisit.opdNo}
                    </div>
                  </div>
                </div>

                {/* Vitals saved on that visit (never today's) */}
                <div className="bg-white dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    <Activity className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    <span>Vitals Recorded at Visit #{activeVisit.visitNo}</span>
                  </div>
                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                    {pastVisitVitals(activeVisit.vitals).map(row => (
                      <div key={row.label} className="bg-slate-50 dark:bg-slate-800/50 p-2 rounded border border-slate-100 dark:border-slate-800 min-w-0">
                        <dt className="text-xs text-slate-600 dark:text-slate-400">{row.label}</dt>
                        <dd className={row.value === NOT_RECORDED ? 'text-slate-500 dark:text-slate-400' : 'font-bold text-slate-800 dark:text-slate-200'}>
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>

                {/* Chief and associated complaints of that visit */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Problems & Complaints Faced (Visit #{activeVisit.visitNo})
                    </h4>
                  </div>

                  <div className="space-y-2 text-xs">
                    {([
                      ['Chief Complaints', activeVisit.caseHistory?.chiefComplaints],
                      ['Associated Complaints', activeVisit.caseHistory?.associatedComplaints],
                    ] as const).map(([title, value]) => {
                      const text = recordedText(value);
                      return (
                        <div key={title}>
                          <span className="font-semibold text-slate-600 dark:text-slate-400 block text-[11px] mb-0.5">{title}</span>
                          <p className={`bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 leading-relaxed whitespace-pre-wrap ${
                            text ? 'text-slate-800 dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'
                          }`}>
                            {text || NOT_RECORDED}
                          </p>
                        </div>
                      );
                    })}

                    {/* Symptoms breakdown if available */}
                    {activeVisit.symptoms && activeVisit.symptoms.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <span className="font-semibold text-slate-600 dark:text-slate-400 block text-[11px]">
                          Specific Symptom Modalities Recorded:
                        </span>
                        <div className="space-y-1">
                          {activeVisit.symptoms.map(s => (
                            <div key={s.id} className="p-2 bg-slate-50 dark:bg-slate-800/40 rounded border border-slate-200 dark:border-slate-700 text-xs">
                              <span className="font-semibold text-teal-800 dark:text-teal-300">{s.location}: </span>
                              <span className="text-slate-800 dark:text-slate-200">{s.sensation}</span>
                              {s.modalities && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  <span className="font-mono">Modalities:</span> {s.modalities}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* The consultation's approved transcript, read-only, line breaks kept */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <FileText className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Voice Audio Transcript (Visit #{activeVisit.visitNo})
                    </h4>
                  </div>
                  {activeTranscript ? (
                    <p
                      tabIndex={0}
                      aria-label={`Voice audio transcript, visit ${activeVisit.visitNo}`}
                      className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words max-h-64 overflow-y-auto pr-1"
                    >
                      {activeTranscript}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{NOT_RECORDED}</p>
                  )}
                </div>

                {/* Case synthesis written at that visit, read-only, line breaks kept */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <FileText className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      Case Synthesis & Miasmatic Totality (Visit #{activeVisit.visitNo})
                    </h4>
                  </div>
                  {recordedText(activeVisit.caseHistory?.summaryOfTheCase) ? (
                    <p
                      tabIndex={0}
                      aria-label={`Case synthesis, visit ${activeVisit.visitNo}`}
                      className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words max-h-64 overflow-y-auto pr-1"
                    >
                      {recordedText(activeVisit.caseHistory?.summaryOfTheCase)}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{NOT_RECORDED}</p>
                  )}
                </div>

                {/* What medicine was prescribed */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-teal-200 dark:border-teal-900/60 shadow-xs space-y-3">
                  <div className="flex items-center justify-between border-b border-teal-100 dark:border-teal-900/60 pb-2">
                    <div className="flex items-center gap-2">
                      <Pill className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-teal-900 dark:text-teal-300">
                        Prescription & Remedies Given (Visit #{activeVisit.visitNo})
                      </h4>
                    </div>
                    <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                      {activeVisit.prescriptions?.length || 0} Remedies
                    </span>
                  </div>

                  {(!activeVisit.prescriptions || activeVisit.prescriptions.length === 0) ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 italic py-2">No homeopathic remedies recorded in this visit file.</p>
                  ) : (
                    <div className="space-y-2">
                      {activeVisit.prescriptions.map(rx => (
                        <div 
                          key={rx.id}
                          className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {rx.medicineName}
                              </span>
                              <span className="font-mono text-xs font-bold bg-teal-100 dark:bg-teal-950/60 text-teal-900 dark:text-teal-300 px-2 py-0.5 rounded border border-teal-300 dark:border-teal-800">
                                {rx.potency}
                              </span>
                            </div>

                            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                              {([
                                ['Dosage', rx.dosage],
                                ['Frequency', rx.prescription],
                                ['Duration', rx.days ? `${rx.days} days` : ''],
                                ['Instructions', rx.tips],
                              ] as const).filter(([, value]) => recordedText(value)).map(([label, value]) => (
                                <React.Fragment key={label}>
                                  <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
                                  <dd className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap">{recordedText(value)}</dd>
                                </React.Fragment>
                              ))}
                            </dl>
                          </div>

                          {onRepeatRemedy && (
                            <button
                              type="button"
                              onClick={() => handleCopyRx(rx)}
                              className="px-3 py-1.5 min-h-11 sm:min-h-0 bg-teal-800 hover:bg-teal-900 dark:bg-teal-700 dark:hover:bg-teal-600 text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors shadow-2xs"
                              title="Repeat this remedy in current consultation prescription"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Repeat in Current Rx</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Menstrual & obstetric history recorded at that visit */}
                {menstrualSummary(activeVisit.physicalGenerals?.menstrual) && (
                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <MenstrualSummary value={activeVisit.physicalGenerals?.menstrual} />
                  </div>
                )}

                {/* Doctor review notes */}
                {(activeVisit.caseHistory?.remediesAndReviewCase || activeVisit.doctorNotes) && (
                  <div className="bg-slate-50/60 dark:bg-slate-950/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wide block">
                      Doctor Review & Clinical Response Notes:
                    </span>
                    <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {activeVisit.caseHistory?.remediesAndReviewCase || activeVisit.doctorNotes}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Modal Footer */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Consulting Visit #{consultingVisit?.visitNo || 1} today
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 min-h-11 sm:min-h-0 bg-slate-800 hover:bg-slate-900 text-white rounded-lg font-medium cursor-pointer transition-colors"
          >
            Close History
          </button>
        </div>
      </div>
    </div>
  );
};
