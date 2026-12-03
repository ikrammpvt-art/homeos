import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Loader2, Printer, RefreshCw, X } from 'lucide-react';
import type { OpdVisit, Patient } from '../types';
import { useClinic } from '../context/ClinicContext';
import { useAuth } from '../context/AuthContext';
import { usePracticeProfile } from '../context/PracticeProfileContext';
import { loadVisitForPrint } from '../services/clinicDataService';
import { BarcodeView } from './BarcodeView';
import { PrescriptionPrintOptionsModal } from './PrescriptionPrintOptionsModal';
import { formatAge } from '../utils/age';
import { formatFullName } from '../utils/names';
import {
  cleanMultiline,
  cleanProfileText,
  clinicContactLine,
  formatProfileDate,
  hasProfileValue,
  prescriptionDoseLine,
} from '../utils/practiceProfile';
import {
  defaultPrintSelection,
  physicalGeneralsPrintExtras,
  physicalGeneralsPrintFields,
  printSectionHasData,
  recordedVitals,
  type PrintSectionKey,
  type PrintSelection,
} from '../utils/printSections';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  mode: 'P' | 'DR'; // Patient copy or Doctor record
}

const labelClass = 'text-[8px] font-semibold uppercase tracking-[0.12em] text-slate-500';
const valueClass = 'mt-0.5 text-[11px] font-semibold leading-snug text-slate-900';
const articleClass =
  'print-container mx-auto w-full max-w-[760px] rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-sm sm:p-8 dark:border-slate-700';

const SectionTitle: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({ children, right }) => (
  <div className="mb-2 flex items-baseline justify-between gap-4 border-b border-slate-300 pb-1">
    <h2 className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-900">{children}</h2>
    {right ? <span className="text-[9px] text-slate-500">{right}</span> : null}
  </div>
);

const TextBlock: React.FC<{ title: string; text: string }> = ({ title, text }) => (
  <section>
    <SectionTitle>{title}</SectionTitle>
    <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-900">{text}</p>
  </section>
);

const PrintFrame: React.FC<{
  mode: 'P' | 'DR';
  onClose: () => void;
  onPrint: () => void;
  printDisabled: boolean;
  children: React.ReactNode;
}> = ({ mode, onClose, onPrint, printDisabled, children }) => (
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
            onClick={onPrint}
            disabled={printDisabled}
            className="flex min-h-10 items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-md hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 disabled:cursor-not-allowed disabled:opacity-50"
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
        {children}
      </div>
    </div>
  </div>
);

/**
 * A4 patient prescription (and the doctor's own copy). Every letterhead line comes from the signed-in
 * doctor's saved profile and their clinic's saved details; the clinical blocks come from the saved visit
 * read fresh from Supabase, so unsaved typing in the open case paper is not printed.
 */
export const PrescriptionPrintModal: React.FC<Props> = ({ isOpen, onClose, mode }) => {
  const { currentVisit, selectedPatient } = useClinic();
  const { user } = useAuth();
  const { doctor, clinic } = usePracticeProfile();
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);
  const [saved, setSaved] = useState<{ visit: OpdVisit; patient: Patient } | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selection, setSelection] = useState<PrintSelection>(defaultPrintSelection);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [printAfterRender, setPrintAfterRender] = useState(false);

  // Print only the sheet, not the app behind it. The sheet lives in its own body-level layer.
  useEffect(() => {
    if (!isOpen) return;
    setSaved(null);
    setLoadState('loading');
    setLoadError('');
    setSelection(defaultPrintSelection());
    setOptionsOpen(false);
    setPrintAfterRender(false);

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

  // Fresh saved copy each time the preview opens. RLS decides whether this user may read the rows.
  useEffect(() => {
    if (!isOpen || !currentVisit) return;
    let cancelled = false;
    setLoadState('loading');
    setLoadError('');
    setSaved(null);

    const clinicCode = currentVisit.clinicCode || user?.clinicCode || selectedPatient?.clinicCode || '';
    loadVisitForPrint(currentVisit.id, clinicCode)
      .then(result => {
        if (cancelled) return;
        if (!result) {
          setLoadState('error');
          setLoadError('This visit is not saved yet. Save the case record, then print.');
          return;
        }
        setSaved(result);
        setLoadState('ready');
      })
      .catch(error => {
        if (cancelled) return;
        setLoadState('error');
        setLoadError(error instanceof Error ? error.message : 'The saved record could not be loaded.');
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, currentVisit?.id, selectedPatient?.id, user?.clinicCode, reloadKey]);

  // Let the chosen sections paint before the browser print dialog opens.
  useEffect(() => {
    if (!printAfterRender) return;
    const timer = window.setTimeout(() => {
      window.print();
      setPrintAfterRender(false);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [printAfterRender]);

  if (!isOpen || !portalEl || !currentVisit || !selectedPatient) return null;

  if (loadState !== 'ready' || !saved) {
    const failed = loadState === 'error';
    return createPortal(
      <PrintFrame mode={mode} onClose={onClose} onPrint={() => setOptionsOpen(true)} printDisabled>
        <article className={articleClass}>
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 px-4 text-center">
            {failed ? (
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                <AlertCircle className="h-5 w-5" />
              </div>
            ) : (
              <Loader2 className="h-6 w-6 animate-spin text-teal-700 dark:text-teal-400" />
            )}
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {failed ? 'Could not load the saved record' : 'Loading the saved record…'}
            </p>
            <p className="max-w-sm text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {failed
                ? loadError
                : 'Reading this visit and patient from the database. The print options open when it is ready.'}
            </p>
            {failed ? (
              <button
                type="button"
                onClick={() => setReloadKey(key => key + 1)}
                className="mt-1 inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Try again
              </button>
            ) : null}
          </div>
        </article>
      </PrintFrame>,
      portalEl,
    );
  }

  const visit = saved.visit;
  const patient = saved.patient;
  const history = visit.caseHistory || ({} as OpdVisit['caseHistory']);
  const symptoms = visit.symptoms || [];
  const prescriptions = visit.prescriptions || [];
  const doctorName = cleanProfileText(doctor.fullName) || (isEmail(user?.name) ? '' : cleanProfileText(user?.name));
  const qualification = cleanProfileText(doctor.qualification);
  const registrationNo = cleanProfileText(doctor.registrationNo);
  const clinicName = cleanProfileText(clinic.name) || cleanProfileText(user?.clinicName);
  const address = cleanMultiline(clinic.address);
  const contact = clinicContactLine(clinic.phone, clinic.email, clinic.website);

  const chiefComplaint = cleanMultiline(history.chiefComplaints);
  const associatedComplaints = cleanMultiline(history.associatedComplaints);
  const patientName = formatFullName(patient) || '—';
  const age = formatAge(patient) || '—';
  const visitDate = formatProfileDate(visit.date) || '—';
  const followUpDate = formatProfileDate(visit.followUpDate) || '—';
  const barcodeValue = patient.hpId || visit.prn;

  const languageLabel =
    visit.prescriptionLanguage === 'Marathi'
      ? 'मराठी प्रिस्क्रिप्शन'
      : visit.prescriptionLanguage === 'Hindi'
        ? 'हिंदी प्रिस्क्रिप्शन'
        : 'English prescription';

  const hasRepertoryNotes =
    symptoms.length > 0 ||
    hasProfileValue(history.rubricAndGesture) ||
    hasProfileValue(history.summaryOfTheCase);

  const show = (key: PrintSectionKey) => selection[key] && printSectionHasData(visit, key);
  const showChief = show('chiefComplaints');
  const showAssociated = show('associatedComplaints');
  const showVitals = show('vitals');
  const showPhysical = show('physicalGenerals');
  const showPrescription = show('prescription');

  const vitals = recordedVitals(visit.vitals);
  const generalFields = physicalGeneralsPrintFields(visit.physicalGenerals);
  const generalExtras = physicalGeneralsPrintExtras(visit.physicalGenerals);
  const showSignature = selection.doctorSignature;
  const showStamp = selection.clinicStamp;
  const showFollowUp = selection.nextFollowUp;
  const hasFooterRight = showSignature || showStamp;
  const footerVisible = showFollowUp || hasFooterRight;
  const footerJustify =
    showFollowUp && hasFooterRight ? 'justify-between' : hasFooterRight ? 'justify-end' : 'justify-start';

  const sheet = (
    <PrintFrame
      mode={mode}
      onClose={onClose}
      onPrint={() => setOptionsOpen(true)}
      printDisabled={false}
    >
      <article className={articleClass}>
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
              {registrationNo ? <div className="mt-0.5 text-[10px] text-slate-600">Reg. No. {registrationNo}</div> : null}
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

        {/* B: patient — always printed */}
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
                {age} / {patient.gender || '—'}
              </div>
            </div>
            <div>
              <div className={labelClass}>PRN / OPD no.</div>
              <div className={`${valueClass} font-mono`}>{visit.prn || '—'}</div>
              <div className="mt-0.5 font-mono text-[9px] leading-snug text-slate-600">
                OPD {visit.opdNo || '—'}
              </div>
            </div>
            <div>
              <div className={labelClass}>Consultation date</div>
              <div className={`${valueClass} font-mono`}>{visitDate}</div>
            </div>
          </div>
        </section>

        <div className="mt-4 space-y-4">
          {/* C: complaints — two columns only when both are chosen */}
          {showChief || showAssociated ? (
            <section>
              <SectionTitle>Complaints</SectionTitle>
              <div className={showChief && showAssociated ? 'grid gap-4 sm:grid-cols-2' : ''}>
                {showChief ? (
                  <div>
                    <div className={labelClass}>Chief complaint</div>
                    <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-900">{chiefComplaint}</p>
                  </div>
                ) : null}
                {showAssociated ? (
                  <div>
                    <div className={labelClass}>Associated complaints</div>
                    <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-900">
                      {associatedComplaints}
                    </p>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* D: only the vitals that were actually saved */}
          {showVitals && vitals.length > 0 ? (
            <section>
              <SectionTitle>Vital parameters</SectionTitle>
              <div className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-4">
                {vitals.map(vital => (
                  <div key={vital.label}>
                    <div className={labelClass}>{vital.label}</div>
                    <div className={valueClass}>{vital.value}</div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {show('ongoingTreatment') ? (
            <TextBlock title="Ongoing treatment" text={cleanMultiline(history.ongoingMedicine)} />
          ) : null}

          {/* E: physical generals as a compact grid, with the longer notes below */}
          {showPhysical ? (
            <section>
              <SectionTitle>Physical generals</SectionTitle>
              {generalFields.length > 0 ? (
                <div className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-3">
                  {generalFields.map(field => (
                    <div key={field.label}>
                      <div className={labelClass}>{field.label}</div>
                      <div className={valueClass}>{field.value}</div>
                    </div>
                  ))}
                </div>
              ) : null}
              {generalExtras.length > 0 ? (
                <div className="mt-3 space-y-1.5">
                  {generalExtras.map(extra => (
                    <div key={extra.label}>
                      <div className={labelClass}>{extra.label}</div>
                      <p className="mt-0.5 whitespace-pre-wrap text-[10.5px] leading-relaxed text-slate-800">
                        {extra.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {show('familyHistory') ? (
            <TextBlock title="Family history" text={cleanMultiline(history.familyHistory)} />
          ) : null}

          {show('surgicalHistory') ? (
            <TextBlock title="Surgical history" text={cleanMultiline(history.sexualAndSurgicalHistory)} />
          ) : null}

          {/* The saved field is still combined until the separate diet box is added. */}
          {show('investigations') ? (
            <TextBlock title="Investigations & diet advised" text={cleanMultiline(history.investigationDietAdvised)} />
          ) : null}

          {show('dietAdvice') ? <TextBlock title="Diet advice" text={cleanMultiline(history.dietAdvice)} /> : null}

          {/* Doctor's confidential repertory notes, only in the doctor record */}
          {mode === 'DR' && hasRepertoryNotes ? (
            <section className="keep-together">
              <SectionTitle>Confidential repertory notes</SectionTitle>
              <div className="space-y-1.5 text-[10.5px] leading-relaxed text-slate-800">
                {symptoms.map(symptom => (
                  <p key={symptom.id}>
                    <strong>[{symptom.location}]:</strong> {symptom.sensation}
                    {hasProfileValue(symptom.modalities) ? ` (modalities: ${symptom.modalities})` : ''}
                    {hasProfileValue(symptom.concomitant) ? ` (concomitant: ${symptom.concomitant})` : ''}
                  </p>
                ))}
                {hasProfileValue(history.rubricAndGesture) && (
                  <p>
                    <strong>Rubrics / delusions:</strong> {history.rubricAndGesture}
                  </p>
                )}
                {hasProfileValue(history.summaryOfTheCase) && (
                  <p className="whitespace-pre-wrap">
                    <strong>Case synthesis:</strong> {history.summaryOfTheCase}
                  </p>
                )}
              </div>
            </section>
          ) : null}

          {showPrescription && prescriptions.length > 0 ? (
            <section>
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
                  {prescriptions.map((rx, index) => (
                    <tr key={rx.id} className="border-b border-slate-200 align-top">
                      <td className="py-2 pr-1 font-mono text-[10px] text-slate-500">{index + 1}</td>
                      <td className="py-2 pr-3">
                        <span className="font-semibold text-slate-900">{rx.medicineName || '—'}</span>
                        {hasProfileValue(rx.potency) ? (
                          <span className="ml-1.5 font-mono text-[10px] text-slate-700">{rx.potency}</span>
                        ) : null}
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
          ) : null}
        </div>

        {/* F: follow-up, seal and signature — each can be left out independently */}
        {footerVisible ? (
          <footer className="keep-together mt-6 border-t border-slate-300 pt-4">
            <div className={`flex flex-wrap items-end gap-6 ${footerJustify}`}>
              {showFollowUp ? (
                <div>
                  <div className={labelClass}>Next follow-up date</div>
                  <div className="mt-0.5 font-mono text-[15px] font-semibold text-slate-900">{followUpDate}</div>
                </div>
              ) : null}
              {hasFooterRight ? (
                <div className="flex flex-wrap items-end gap-5">
                  {showStamp ? (
                    <div className="flex h-14 w-24 items-center justify-center border border-dashed border-slate-400 text-[8px] uppercase tracking-wide text-slate-500">
                      Clinic seal
                    </div>
                  ) : null}
                  {showSignature ? (
                    <div className="text-center">
                      <div className="mb-1 w-48 border-b border-slate-500" />
                      <div className="text-[11px] font-semibold text-slate-900">{doctorName || '\u00A0'}</div>
                      <div className="text-[8.5px] text-slate-500">Signature</div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </footer>
        ) : null}
      </article>
    </PrintFrame>
  );

  return (
    <>
      {createPortal(sheet, portalEl)}
      {optionsOpen ? (
        <PrescriptionPrintOptionsModal
          visit={visit}
          initialSelection={selection}
          onClose={() => setOptionsOpen(false)}
          onPreview={next => {
            setSelection(next);
            setOptionsOpen(false);
          }}
          onPrint={next => {
            setSelection(next);
            setOptionsOpen(false);
            setPrintAfterRender(true);
          }}
        />
      ) : null}
    </>
  );
};

function isEmail(value: string | undefined): boolean {
  return Boolean(value && value.includes('@'));
}
