import type { Patient, OpdVisit, CertificateRecord } from '../types';

/**
 * Pure translation between the app's objects and database rows. No network, no Supabase,
 * so the browser and the import script (scripts/import-legacy.mjs) use the very same code.
 */

export interface PatientRow {
  id: string;
  clinic_id: string;
  prn: string;
  /** Read-only: the database makes the HomeOS Patient ID. It is never sent when saving. */
  hp_id?: string;
  /** Read-only: when the database last changed the row (used by the live check). */
  updated_at?: string;
  data: Record<string, unknown>;
}

export interface VisitRow {
  id: string;
  clinic_id: string;
  patient_id: string;
  visit_no: number;
  opd_no: number | null;
  date: string;
  status: string;
  vitals: Record<string, unknown>;
  case_history: Record<string, unknown>;
  prescriptions: Record<string, unknown>;
  notes: Record<string, unknown>;
  /** Read-only: when the database last changed the row (used by the live check). */
  updated_at?: string;
}

export interface CertificateRow {
  id: string;
  clinic_id: string;
  patient_id: string | null;
  data: Record<string, unknown>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
export const newId = (): string => crypto.randomUUID();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function formatOpdNo(clinicCode: string, n: number): string {
  return `${clinicCode}-OPD-${String(n).padStart(3, '0')}`;
}

function parseOpdNo(opdNo: string | undefined): number | null {
  const m = String(opdNo || '').match(/(\d+)\s*$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isInteger(n) && n > 0 && n < 2_000_000_000 ? n : null;
}

// ---------- patients ----------

export function patientToRow(p: Patient, clinicId: string): PatientRow {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, prn, hpId: _hp, clinicId: _cid, clinicCode: _cc, ...data } = p;
  return { id, clinic_id: clinicId, prn: String(prn || '').trim(), data: data as Record<string, unknown> };
}

export function rowToPatient(r: PatientRow, clinicCode: string): Patient {
  return { ...(r.data as object), id: r.id, prn: r.prn, hpId: r.hp_id || undefined, clinicId: r.clinic_id, clinicCode } as Patient;
}

// ---------- visits ----------

export function visitToRow(v: OpdVisit, clinicId: string): VisitRow {
  return {
    id: v.id,
    clinic_id: clinicId,
    patient_id: v.patientId,
    visit_no: v.visitNo,
    opd_no: parseOpdNo(v.opdNo),
    date: DATE_RE.test(v.date) ? v.date : new Date().toISOString().split('T')[0],
    status: v.status,
    vitals: v.vitals as unknown as Record<string, unknown>,
    case_history: {
      caseHistory: v.caseHistory,
      symptoms: v.symptoms,
      physicalGenerals: v.physicalGenerals,
      mindLanguages: v.mindLanguages,
      functionalMatrix: v.functionalMatrix,
      audioTranscript: v.audioTranscript ?? '',
    },
    prescriptions: { items: v.prescriptions, language: v.prescriptionLanguage },
    notes: {
      time: v.time,
      isNewPatient: v.isNewPatient,
      followUpDate: v.followUpDate,
      doctorNotes: v.doctorNotes,
      feesCharged: v.feesCharged,
    },
  };
}

function feeFromNotes(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const fee = Number(value);
  return Number.isFinite(fee) && fee >= 0 ? fee : null;
}

export function rowToVisit(r: VisitRow, prn: string, clinicCode: string): OpdVisit {
  const ch = (r.case_history || {}) as Record<string, any>;
  const rx = (r.prescriptions || {}) as Record<string, any>;
  const notes = (r.notes || {}) as Record<string, any>;
  return {
    id: r.id,
    opdNo: r.opd_no ? formatOpdNo(clinicCode, r.opd_no) : '',
    patientId: r.patient_id,
    prn,
    visitNo: r.visit_no,
    date: r.date,
    time: notes.time || '',
    status: r.status as OpdVisit['status'],
    isNewPatient: Boolean(notes.isNewPatient),
    vitals: r.vitals as unknown as OpdVisit['vitals'],
    symptoms: ch.symptoms || [],
    caseHistory: ch.caseHistory,
    physicalGenerals: ch.physicalGenerals,
    mindLanguages: ch.mindLanguages,
    functionalMatrix: ch.functionalMatrix,
    prescriptions: rx.items || [],
    prescriptionLanguage: rx.language || 'English',
    followUpDate: notes.followUpDate || '',
    doctorNotes: notes.doctorNotes || '',
    feesCharged: feeFromNotes(notes.feesCharged),
    audioTranscript: ch.audioTranscript || undefined,
    clinicId: r.clinic_id,
    clinicCode,
  };
}

// ---------- certificates ----------

export function certToRow(c: CertificateRecord, clinicId: string): CertificateRow {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, patientId, ...data } = c;
  return { id, clinic_id: clinicId, patient_id: isUuid(patientId) ? patientId : null, data: data as Record<string, unknown> };
}

export function rowToCert(r: CertificateRow): CertificateRecord {
  return { ...(r.data as object), id: r.id, patientId: r.patient_id || '' } as CertificateRecord;
}
