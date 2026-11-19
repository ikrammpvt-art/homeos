import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer } from 'lucide-react';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { usePracticeProfile } from '../context/PracticeProfileContext';
import { BarcodeView } from './BarcodeView';
import { formatAge } from '../utils/age';
import { formatFullName } from '../utils/names';
import {
  cleanMultiline,
  cleanProfileText,
  clinicContactLine,
  displayBloodPressure,
  displayVital,
  formatProfileDate,
  hasProfileValue,
  prescriptionDoseLine,
} from '../utils/practiceProfile';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  mode: 'P' | 'DR'; // Patient copy or Doctor record
}

const labelClass = 'text-[8px] font-semibold uppercase tracking-[0.12em] text-slate-500';
const valueClass = 'mt-0.5 text-[11px] font-semibold leading-snug text-slate-900';

const SectionTitle: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
  <div className="mb-2 flex items-baseline justify-between gap-4 border-b border-slate-300 pb-1">
    <h2 className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-900">{children}</h2>
    {right ? <span className="text-[9px] text-slate-500">{right}</span> : null}
  </div>
);

/**
 * A4 patient prescription (and the doctor's own copy). Every letterhead line comes from the signed-in
 * doctor's saved profile and their clinic's saved details; nothing is typed again or hardcoded here.
 */
export const PrescriptionPrintModal: React.FC<Props> = ({ isOpen, onClose, mode }) => {
  const { currentVisit, selectedPatient } = useClinic();
  const { user } = useAuth();
  const { doctor, clinic } = usePracticeProfile();
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);

  // Print only the sheet, not the app behind it. The sheet lives in its own body-level layer.
  useEffect(() => {
    if (!isOpen) return;
    const el = document.createElement('div');
    el.className = 'print-portal';
    document.body.appendChild(el);
    document.body.classList.add('print-prescription');
    setPortalEl(el);
    return () => {
      document.body.classList.remove('print-prescription');
      el.remove();
      setPortalEl(null);
    };
  }, [isOpen]);

  if (!isOpen || !portalEl || !currentVisit || !selectedPatient) return null;

  const doctorName = cleanProfileText(doctor.fullName) || (isEmail(user?.name) ? '' : cleanProfileText(user?.name));
  const qualification = cleanProfileText(doctor.qualification);
  const registrationNo = cleanProfileText(doctor.registrationNo);
  const clinicName = cleanProfileText(clinic.name) || cleanProfileText(user?.clinicName);
  const address = cleanMultiline(clinic.address);
  const contact = clinicContactLine(clinic.phone, clinic.email, clinic.website);

  const chiefComplaint = cleanMultiline(currentVisit.caseHistory.chiefComplaints);
  const associatedComplaints = cleanMultiline(currentVisit.caseHistory.associatedComplaints);
  const patientName = formatFullName(selectedPatient) || '—';
  const age = formatAge(selectedPatient) || '—';
  const visitDate = formatProfileDate(currentVisit.date) || '—';
  const followUpDate = formatProfileDate(currentVisit.followUpDate) || '—';
  const barcodeValue = selectedPatient.hpId || currentVisit.prn;

  const instructions = [
    ['Medicine instructions', cleanMultiline(currentVisit.caseHistory.medicinePrescribedNotes)],
    ['Diet and lifestyle', cleanMultiline(currentVisit.caseHistory.investigationDietAdvised)],
    ['Instructions to follow', cleanMultiline(currentVisit.caseHistory.instructionsToFollow)],
    ['Special advice', cleanMultiline(currentVisit.caseHistory.feesSpecialInstructionSos)],
  ].filter(([, text]) => hasProfileValue(text)) as [string, string][];

  const languageLabel =
    currentVisit.prescriptionLanguage === 'Marathi'
      ? 'मराठी प्रिस्क्रिप्शन'
      : currentVisit.prescriptionLanguage === 'Hindi'
        ? 'हिंदी प्रिस्क्रिप्शन'
        : 'English prescription';

  const hasRepertoryNotes =
    currentVisit.symptoms.length > 0 ||
    hasProfileValue(currentVisit.caseHistory.rubricAndGesture) ||
    hasProfileValue(currentVisit.caseHistory.summaryOfTheCase);

  const sheet = (
    <div className="print-root fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-3 backdrop-blur-xs sm:p-6 animate-modal-backdrop">
      <div className="w-full max-w-[820px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-modal-dialog">
        <div className="no-print flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-3 text-white sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Printer className="h-5 w-5 shrink-0 text-teal-400" />
            <h3 className="truncate text-sm font-bold tracking-wide">
              PRESCRIPTION PREVIEW ({mode === 'P' ? 'PATIENT COPY' : 'DOCTOR RECORD'})
            </h3>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex min-h-10 items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-md hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              <Printer className="h-4 w-4" />
              <span>Print A4</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close prescription preview"
              className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="print-scroll max-h-[calc(100vh-8rem)] overflow-y-auto bg-slate-100 p-3 sm:p-6 dark:bg-slate-950">
          <article className="print-container mx-auto w-full max-w-[760px] rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-sm sm:p-8 dark:border-slate-700">
            {/* A: doctor and clinic letterhead */}
            <header className="keep-together">
              <div className="flex items-start justify-between gap-6">
                <div className="min-w-0">
                  <p className="text-[8px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                    {mode === 'P' ? 'Prescription' : 'Clinical record'}
                  </p>
                  <h1 className="mt-1 text-[25px] font-semibold leading-tight tracking-tight text-slate-900">
                    {clinicName || 'Clinic details not set'}
                  </h1>
                  <div className="mt-2 text-[13px] font-semibold text-slate-900">
                    {doctorName || 'Doctor name not set'}
                    {qualification ? <span className="font-normal text-slate-700">, {qualification}</span> : null}
                  </div>
                  {registrationNo ? (
                    <div className="mt-0.5 text-[10px] text-slate-600">Reg. No. {registrationNo}</div>
                  ) : null}
                </div>
                <div className="shrink-0">
                  <BarcodeView value={barcodeValue} width={1.1} height={30} />
                </div>
              </div>
              {(address || contact) && (
                <div className="mt-3 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-700">
                  {address ? <p className="whitespace-pre-wrap">{address}</p> : null}
                  {contact ? <p className="mt-0.5">{contact}</p> : null}
                </div>
              )}
              <div className="mt-3 border-t-2 border-slate-900" />
            </header>

            {/* B: patient */}
            <section className="keep-together mt-4">
              <SectionTitle>Patient</SectionTitle>
              <div className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
                <div>
                  <div className={labelClass}>Patient name</div>
                  <div className={valueClass}>{patientName}</div>
                </div>
                <div>
                  <div className={labelClass}>Age / sex</div>
                  <div className={valueClass}>
                    {age} / {selectedPatient.gender || '—'}
                  </div>
                </div>
                <div>
                  <div className={labelClass}>PRN / OPD no.</div>
                  <div className={`${valueClass} font-mono`}>{currentVisit.prn || '—'}</div>
                  <div className="mt-0.5 font-mono text-[9px] leading-snug text-slate-600">
                    OPD {currentVisit.opdNo || '—'}
                  </div>
                </div>
                <div>
                  <div className={labelClass}>Consultation date</div>
                  <div className={`${valueClass} font-mono`}>{visitDate}</div>
                </div>
              </div>
            </section>

            {/* C: vitals */}
            <section className="keep-together mt-4">
              <SectionTitle>Vitals</SectionTitle>
              <div className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-6">
                <div>
                  <div className={labelClass}>SpO2</div>
                  <div className={valueClass}>{displayVital(currentVisit.vitals.spo2Pct, '%')}</div>
                </div>
                <div>
                  <div className={labelClass}>Blood pressure</div>
                  <div className={valueClass}>
                    {displayBloodPressure(currentVisit.vitals.bpSys, currentVisit.vitals.bpDia)}
                  </div>
                </div>
                <div>
                  <div className={labelClass}>RBS</div>
                  <div className={valueClass}>{displayVital(currentVisit.vitals.bslR, 'mg/dL')}</div>
                </div>
                <div>
                  <div className={labelClass}>Height</div>
                  <div className={valueClass}>{displayVital(currentVisit.vitals.heightCm, 'cm')}</div>
                </div>
                <div>
                  <div className={labelClass}>Weight</div>
                  <div className={valueClass}>{displayVital(currentVisit.vitals.weightKg, 'kg')}</div>
                </div>
                <div>
                  <div className={labelClass}>BMI</div>
                  <div className={valueClass}>{displayVital(currentVisit.vitals.bmi)}</div>
                </div>
              </div>
            </section>

            {/* D: complaints */}
            {(hasProfileValue(chiefComplaint) || hasProfileValue(associatedComplaints)) && (
              <section className="mt-4">
                <SectionTitle>Complaints</SectionTitle>
                <div className="grid gap-4 sm:grid-cols-2">
                  {hasProfileValue(chiefComplaint) && (
                    <div>
                      <div className={labelClass}>Chief complaint</div>
                      <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-900">{chiefComplaint}</p>
                    </div>
                  )}
                  {hasProfileValue(associatedComplaints) && (
                    <div>
                      <div className={labelClass}>Associated complaints</div>
                      <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-900">
                        {associatedComplaints}
                      </p>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Doctor's confidential repertory notes, only in the doctor record */}
            {mode === 'DR' && hasRepertoryNotes && (
              <section className="keep-together mt-4">
                <SectionTitle>Confidential repertory notes</SectionTitle>
                <div className="space-y-1.5 text-[10.5px] leading-relaxed text-slate-800">
                  {currentVisit.symptoms.map(symptom => (
                    <p key={symptom.id}>
                      <strong>[{symptom.location}]:</strong> {symptom.sensation}
                      {hasProfileValue(symptom.modalities) ? ` (modalities: ${symptom.modalities})` : ''}
                      {hasProfileValue(symptom.concomitant) ? ` (concomitant: ${symptom.concomitant})` : ''}
                    </p>
                  ))}
                  {hasProfileValue(currentVisit.caseHistory.rubricAndGesture) && (
                    <p>
                      <strong>Rubrics / delusions:</strong> {currentVisit.caseHistory.rubricAndGesture}
                    </p>
                  )}
                  {hasProfileValue(currentVisit.caseHistory.summaryOfTheCase) && (
                    <p className="whitespace-pre-wrap">
                      <strong>Case synthesis:</strong> {currentVisit.caseHistory.summaryOfTheCase}
                    </p>
                  )}
                </div>
              </section>
            )}

            {/* E: prescription */}
            {currentVisit.prescriptions.length > 0 && (
              <section className="mt-5">
                <SectionTitle right={languageLabel}>Rx</SectionTitle>
                <table className="rx-table w-full border-collapse text-left text-[10.5px]">
                  <thead>
                    <tr className="border-b border-slate-900 text-[8px] uppercase tracking-[0.1em] text-slate-600">
                      <th className="w-6 py-1.5 pr-1 font-semibold">#</th>
                      <th className="py-1.5 pr-3 font-semibold">Medicine &amp; potency</th>
                      <th className="py-1.5 pr-3 font-semibold">Dosage / frequency</th>
                      <th className="w-20 py-1.5 pr-3 font-semibold">Duration</th>
                      <th className="py-1.5 font-semibold">Directions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentVisit.prescriptions.map((rx, index) => (
                      <tr key={rx.id} className="border-b border-slate-200 align-top">
                        <td className="py-2 pr-1 font-mono text-[10px] text-slate-500">{index + 1}</td>
                        <td className="py-2 pr-3">
                          <span className="font-semibold text-slate-900">{rx.medicineName || '—'}</span>
                          {hasProfileValue(rx.potency) && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-700">{rx.potency}</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-slate-900">{prescriptionDoseLine(rx.dosage, rx.prescription)}</td>
                        <td className="py-2 pr-3 font-mono text-slate-900">
                          {hasProfileValue(rx.days) ? `${rx.days} days` : '—'}
                        </td>
                        <td className="py-2 text-slate-700">{hasProfileValue(rx.tips) ? rx.tips : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {/* F: instructions the doctor actually entered */}
            {instructions.length > 0 && (
              <section className="keep-together mt-5">
                <SectionTitle>Instructions</SectionTitle>
                <div className="space-y-1.5 text-[10.5px] leading-relaxed text-slate-900">
                  {instructions.map(([label, text]) => (
                    <p key={label}>
                      <span className="font-semibold">{label}: </span>
                      <span className="whitespace-pre-wrap">{text}</span>
                    </p>
                  ))}
                </div>
              </section>
            )}

            {/* G: follow-up and signature */}
            <footer className="keep-together mt-6 border-t border-slate-300 pt-4">
              <div className="flex items-end justify-between gap-6">
                <div>
                  <div className={labelClass}>Next follow-up date</div>
                  <div className="mt-0.5 font-mono text-[15px] font-semibold text-slate-900">{followUpDate}</div>
                </div>
                <div className="flex items-end gap-5">
                  <div className="flex h-14 w-24 items-center justify-center border border-dashed border-slate-400 text-[8px] uppercase tracking-wide text-slate-500">
                    Clinic seal
                  </div>
                  <div className="text-center">
                    <div className="mb-1 w-48 border-b border-slate-500" />
                    <div className="text-[11px] font-semibold text-slate-900">{doctorName || '\u00A0'}</div>
                    <div className="text-[8.5px] text-slate-500">Signature</div>
                  </div>
                </div>
              </div>
            </footer>
          </article>
        </div>
      </div>
    </div>
  );

  return createPortal(sheet, portalEl);
};

function isEmail(value: string | undefined): boolean {
  return Boolean(value && value.includes('@'));
}
